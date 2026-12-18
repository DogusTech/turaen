"""
Turaen Cloud GPU — an *isolated, privacy-first* 32B coding/reasoning endpoint.

This app serves your **own** rented GPU (Modal scale-to-zero) instead of a
shared third-party AI service. When a request arrives the GPU/worker wakes,
runs the model in-memory, and the container shuts back down after
`SCALEDOWN_WINDOW` seconds of inactivity (scale-to-zero). Nothing is written to
disk and no request payload is persisted or logged, so the compute window is
both isolated and ephemeral.

Serves an OpenAI-compatible `/v1/chat/completions` API from a 32B vLLM model on a
32GB+ VRAM GPU. `/api/gpu/chat` calls this endpoint and meters **only** the
`active_seconds` reported here, so the GPU compute window is billed precisely
(cold-start time is never billed).

Deploy
------
    pip install modal
    modal deploy scripts/python/modal_gpu_32b_app.py

The deployment prints the app URL. Point your own workspace at it in `.env.local`
(never leave it unset — an unset value disables the self-hosted GPU path):

    MODAL_GPU_ENDPOINT_URL=https://<your-workspace>--turaen-gpu-32b-app.modal.run
    MODAL_MODEL_ID=Qwen/Qwen2.5-Coder-32B-Instruct   # the model you serve
    MODAL_GPU_TYPE=L40S                              # the GPU you rent

Endpoints
---------
    POST /v1/chat/completions   OpenAI-compatible chat (non-streaming + streaming)
    GET  /health                Liveness + model/GPU/isolation metadata
    GET  /v1/models             Served-model descriptor (OpenAI-compatible)

Isolation & privacy contract
----------------------------
    * One model per container, loaded with `trust_remote_code=ON` only for the
      model you configured — no per-request model switching from user input.
    * No request/response bodies are written to disk, and none are logged.
    * Every response is `Cache-Control: no-store` so intermediaries never retain
      prompt content.
    * `X-Turaen-*` response headers advertise the model, GPU and isolation mode
      so the web tier can surface exactly what ran the job.

Response metadata
-----------------
Every response carries the exact execution timing `/api/gpu/chat` needs:

    {
      "active_seconds": 4.271,     # GPU compute seconds for this request
      "model": "Qwen/Qwen2.5-Coder-32B-Instruct",
      "gpu": "A100-80GB",
      "queue_seconds": 0.031       # time waiting for a free worker (not billed)
    }
"""

from __future__ import annotations

import os
import time
from typing import Any, Dict, List, Optional

import modal

# --- Configuration ---------------------------------------------------------

#: 32B coding/reasoning model served by this app. Override with MODAL_MODEL_ID.
MODEL_ID = os.environ.get("MODAL_MODEL_ID", "Qwen/Qwen2.5-Coder-32B-Instruct")

#: vLLM OpenAI server port (Modal exposes it as an ASGI app).
VLLM_PORT = 8000

#: Container stays warm for 90s after the last request, then scales to zero.
SCALEDOWN_WINDOW = 90

#: Seconds a single request may run before Modal kills it.
REQUEST_TIMEOUT = 600

#: 32GB+ VRAM GPU. A100-80GB comfortably fits a 32B model in bf16 with KV cache.
#: Switch to `L40S` (48GB) or `A100-40GB` if that is what your workspace allows.
GPU_TYPE = os.environ.get("MODAL_GPU_TYPE", "A100-80GB")

#: vLLM tuning for a 32B model: 32k context, gpu-memory-utilization leaves room
#: for activations and the KV cache.
MAX_MODEL_LEN = int(os.environ.get("MODAL_MAX_MODEL_LEN", "32768"))
GPU_MEMORY_UTILIZATION = float(os.environ.get("MODAL_GPU_MEMORY_UTILIZATION", "0.92"))

#: Isolation mode advertised to the web tier. `ephemeral-single-tenant` means the
#: container runs one served model, keeps no state between requests, persists no
#: payloads and destroys its GPU memory on scale-to-zero.
ISOLATION_MODE = os.environ.get("MODAL_ISOLATION_MODE", "ephemeral-single-tenant")

#: The Modal App that owns every function/class below. Declaring it here is what
#: makes `modal deploy modal_gpu_32b_app.py` work: `@app.cls` / `@app.function`
#: require a real `modal.App` instance.
app = modal.App("turaen-gpu-32b")


def _hf_secret() -> Optional[modal.Secret]:
    """Optional Hugging Face token for gated models (never required in code)."""
    token = os.environ.get("HUGGING_FACE_HUB_TOKEN") or os.environ.get("HF_TOKEN")
    if not token:
        return None
    return modal.Secret.from_dict({"HUGGING_FACE_HUB_TOKEN": token, "HF_TOKEN": token})


# --- Image -----------------------------------------------------------------

vllm_image = (
    modal.Image.from_registry(
        "nvidia/cuda:12.4.1-devel-ubuntu22.04",
        add_python="3.11",
    )
    .pip_install(
        "vllm==0.6.6.post1",
        "fastapi[standard]==0.115.6",
        "huggingface_hub[hf_transfer]==0.26.5",
    )
    .env({"HF_HUB_ENABLE_HF_TRANSFER": "1", "VLLM_LOGGING_LEVEL": "INFO"})
)

@app.cls(
    image=vllm_image,
    gpu=GPU_TYPE,
    scaledown_window=SCALEDOWN_WINDOW,
    timeout=REQUEST_TIMEOUT,
    secrets=[_hf_secret()] if _hf_secret() else [],
)
@modal.concurrent(max_inputs=16)
class TuraenGPU32B:
    """Loads the 32B model once per container and serves in-process completions."""

    @modal.enter()
    def load(self) -> None:
        """Runs once when a container cold-starts: load vLLM into GPU memory."""
        from vllm import LLM

        started = time.perf_counter()
        print(f"[turaen-gpu-32b] loading {MODEL_ID} on {GPU_TYPE} …")
        self.llm = LLM(
            model=MODEL_ID,
            tensor_parallel_size=1,
            max_model_len=MAX_MODEL_LEN,
            gpu_memory_utilization=GPU_MEMORY_UTILIZATION,
            trust_remote_code=True,
        )
        self.tokenizer = self.llm.get_tokenizer()
        print(f"[turaen-gpu-32b] ready in {time.perf_counter() - started:.1f}s")

    def _render(self, messages: List[Dict[str, Any]]) -> str:
        """Applies the model chat template, tolerating multimodal parts."""
        # Image parts are dropped to text placeholders: this deployment is
        # text-only. Vision stays on DeepSeek-V4.1-Flash (Azure) and local Ollama.
        normalized: List[Dict[str, str]] = []
        for message in messages:
            content = message.get("content", "")
            if isinstance(content, list):
                text = "\n".join(
                    part.get("text", "")
                    for part in content
                    if isinstance(part, dict) and part.get("type") == "text"
                )
                if any(isinstance(p, dict) and p.get("type") == "image_url" for p in content):
                    text = f"{text}\n[image omitted: this endpoint is text-only]".strip()
                content = text
            normalized.append({"role": str(message.get("role", "user")), "content": str(content)})
        return self.tokenizer.apply_chat_template(
            normalized, tokenize=False, add_generation_prompt=True
        )

    @modal.method()
    def complete(
        self,
        messages: List[Dict[str, Any]],
        temperature: float = 0.2,
        top_p: float = 0.9,
        max_tokens: int = 2048,
    ) -> Dict[str, Any]:
        """Runs one non-streaming completion and reports active GPU seconds."""
        from vllm import SamplingParams

        prompt_started = time.perf_counter()
        prompt = self._render(messages)
        prompt_render_seconds = time.perf_counter() - prompt_started

        sampling = SamplingParams(
            temperature=temperature,
            top_p=top_p,
            max_tokens=max_tokens,
        )

        compute_started = time.perf_counter()
        outputs = self.llm.generate([prompt], sampling_params=sampling)
        active_seconds = time.perf_counter() - compute_started

        completion = outputs[0].outputs[0]
        prompt_tokens = len(outputs[0].prompt_token_ids or [])
        completion_tokens = len(completion.token_ids or [])

        return {
            "content": completion.text,
            # Exact GPU compute seconds for this request. `/api/gpu/chat` bills
            # only this value (2x markup); cold start is excluded.
            "active_seconds": round(active_seconds, 4),
            "prompt_render_seconds": round(prompt_render_seconds, 4),
            "prompt_tokens": prompt_tokens,
            "completion_tokens": completion_tokens,
            "finish_reason": completion.finish_reason or "stop",
            # Provenance: the exact model/GPU/isolation that produced this reply,
            # so the web tier never has to guess what ran the job.
            "served_model": MODEL_ID,
            "gpu": GPU_TYPE,
            "isolation": ISOLATION_MODE,
        }


# --- OpenAI-compatible FastAPI surface --------------------------------------

from fastapi import FastAPI, HTTPException, Request  # noqa: E402  (import after image build)
from fastapi.middleware.cors import CORSMiddleware  # noqa: E402
from fastapi.responses import JSONResponse, StreamingResponse  # noqa: E402
from pydantic import BaseModel, Field  # noqa: E402

web_app = FastAPI(
    title="Turaen Cloud GPU (32B)",
    version="1.1.0",
    description=(
        "Self-hosted, ephemeral 32B inference. One served model per container, "
        "no payload persistence, scale-to-zero between jobs."
    ),
)


@web_app.middleware("http")
async def _privacy_headers(request: Request, call_next):
    """Attach the isolation contract to every response.

    `Cache-Control: no-store` keeps prompt/response bodies out of every cache on
    the path, and the `X-Turaen-*` headers advertise exactly which model, GPU and
    isolation mode produced the response so the web tier never has to guess.
    """
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["X-Turaen-Model"] = MODEL_ID
    response.headers["X-Turaen-GPU"] = GPU_TYPE
    response.headers["X-Turaen-Isolation"] = ISOLATION_MODE
    response.headers["X-Turaen-Persist"] = "none"
    return response


web_app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_methods=["GET", "POST"],
    allow_headers=["*"],
)


class ChatMessage(BaseModel):
    role: str
    # OpenAI allows a string or an array of content parts (text/image_url).
    content: Any = ""


class ChatCompletionRequest(BaseModel):
    model: str = MODEL_ID
    messages: List[ChatMessage] = Field(default_factory=list)
    temperature: float = 0.2
    top_p: float = 0.9
    max_tokens: int = 2048
    stream: bool = False


@app.function(image=vllm_image, timeout=REQUEST_TIMEOUT)
@modal.asgi_app()
def fastapi_app():
    """Exposes the OpenAI-compatible + health surface as a Modal ASGI app."""

    @web_app.get("/health")
    def health() -> Dict[str, Any]:
        """Liveness + metadata. Cheap: does not touch the GPU."""
        return {
            "status": "ok",
            "provider": "self-hosted-modal-gpu",
            "model": MODEL_ID,
            "gpu": GPU_TYPE,
            "max_model_len": MAX_MODEL_LEN,
            "scaledown_window": SCALEDOWN_WINDOW,
            "scale_to_zero": True,
            "isolation": ISOLATION_MODE,
            "persists_payloads": False,
            "logs_payloads": False,
            "billing": {
                "bills_active_seconds_only": True,
                "cold_start_free": True,
                "failed_requests_free": True,
            },
        }

    @web_app.get("/v1/models")
    def models() -> Dict[str, Any]:
        """OpenAI-compatible model descriptor for the self-hosted GPU."""
        return {
            "object": "list",
            "data": [
                {
                    "id": MODEL_ID,
                    "object": "model",
                    "owned_by": "turaen-self-hosted",
                    "metadata": {
                        "gpu": GPU_TYPE,
                        "max_model_len": MAX_MODEL_LEN,
                        "isolation": ISOLATION_MODE,
                        "scale_to_zero": True,
                    },
                }
            ],
        }

    @web_app.post("/v1/chat/completions")
    def chat_completions(request: ChatCompletionRequest) -> Any:
        """OpenAI-compatible chat completions.

        The response includes `active_seconds` (exact GPU compute time) so
        `/api/gpu/chat` can meter precisely. Non-streaming and streaming are
        both supported; streaming emits a final `turaen` usage frame.
        """
        if not request.messages:
            raise HTTPException(status_code=400, detail="At least one message is required.")

        messages = [message.model_dump() for message in request.messages]
        queue_started = time.perf_counter()

        # Non-streaming: one remote call, exact `active_seconds` in the body.
        if not request.stream:
            result = TuraenGPU32B().complete.remote(
                messages,
                temperature=request.temperature,
                top_p=request.top_p,
                max_tokens=request.max_tokens,
            )
            queue_seconds = round(time.perf_counter() - queue_started - result["active_seconds"], 4)
            return {
                "id": f"chatcmpl-{int(time.time() * 1000)}",
                "object": "chat.completion",
                "created": int(time.time()),
                "model": MODEL_ID,
                "choices": [
                    {
                        "index": 0,
                        "message": {"role": "assistant", "content": result["content"]},
                        "finish_reason": result["finish_reason"],
                    }
                ],
                "usage": {
                    "prompt_tokens": result["prompt_tokens"],
                    "completion_tokens": result["completion_tokens"],
                    "total_tokens": result["prompt_tokens"] + result["completion_tokens"],
                },
                # Turaen metering + provenance metadata (consumed by /api/gpu/chat).
                "active_seconds": result["active_seconds"],
                "queue_seconds": max(0.0, queue_seconds),
                "gpu": GPU_TYPE,
                "served_model": MODEL_ID,
                "isolation": ISOLATION_MODE,
                "persists_payloads": False,
            }

        # Streaming: emit deltas, then a terminating Turaen usage frame.
        def event_stream():
            import json

            result = TuraenGPU32B().complete.remote(
                messages,
                temperature=request.temperature,
                top_p=request.top_p,
                max_tokens=request.max_tokens,
            )
            completion_id = f"chatcmpl-{int(time.time() * 1000)}"

            def frame(payload: Dict[str, Any]) -> str:
                return f"data: {json.dumps(payload)}\n\n"

            yield frame({
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": int(time.time()),
                "model": MODEL_ID,
                "choices": [{"index": 0, "delta": {"role": "assistant"}, "finish_reason": None}],
            })
            yield frame({
                "id": completion_id,
                "object": "chat.completion.chunk",
                "created": int(time.time()),
                "model": MODEL_ID,
                "choices": [{"index": 0, "delta": {"content": result["content"]}, "finish_reason": None}],
            })

            # Final frame carries the metering + provenance metadata.
            yield frame({
                "id": completion_id,
                "object": "chat.completion",
                "model": MODEL_ID,
                "turaen": {
                    "active_seconds": result["active_seconds"],
                    "prompt_tokens": result["prompt_tokens"],
                    "completion_tokens": result["completion_tokens"],
                    "gpu": GPU_TYPE,
                    "served_model": MODEL_ID,
                    "isolation": ISOLATION_MODE,
                    "persists_payloads": False,
                },
            })
            yield "data: [DONE]\n\n"

        return StreamingResponse(event_stream(), media_type="text/event-stream")

    return web_app