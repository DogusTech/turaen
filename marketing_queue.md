# Turaen developer outreach | 2026-12-16

Local review queue. Checking a box does not publish or send anything. Recheck for duplicates, newer replies and resolved issues immediately before using a draft. Skip a thread if the answer is already there.

## 1. GitHub

The [product page](https://turaen.com) describes free local Ollama usage on Windows. [The source repository](https://github.com/DogusTech/turaen) is public and GitHub identifies its license as MIT. An unauthenticated MCP `initialize` returned HTTP 200; `tools/list` returned `plan_verification_loop`, `assess_local_model_fit`, and `get_turaen_capabilities`. The hosted endpoint is not a remote terminal.

### Awesome-list entries

Checked the following target READMEs and searched open PRs for "Turaen"; no match in the three desktop targets or the remote MCP target. Dates below are last pushes, not evidence of maintainer endorsement.

- [x] **First choice:** [**EndoTheDev/Awesome-Ollama**](https://github.com/EndoTheDev/Awesome-Ollama#coding-agents) (Nov 30). `README.md` → Coding Agents. [Rules](https://github.com/EndoTheDev/Awesome-Ollama/blob/HEAD/CONTRIBUTING.md): one row, repository link, approved install label, no mention of Ollama in the description. In the target checkout run `python scripts/lint.py README.md --fix`, then `python scripts/lint.py README.md` before opening. Title: `Add Turaen to Coding Agents`.

```markdown
| [Turaen](https://github.com/DogusTech/turaen) | Windows desktop coding agent that edits repositories, runs PowerShell commands, and shows line-by-line diffs | Download | MIT |
```

- [x] [**rafska/awesome-local-llm**](https://github.com/rafska/awesome-local-llm#coding-agents) (Nov 27). `README.md` → Coding Agents, not the model list under Coding. [Rules](https://github.com/rafska/awesome-local-llm/blob/HEAD/CONTRIBUTING.md): fork, edit README, describe the addition in a PR. Title: `Add Turaen as a Windows local coding agent`.

```markdown
- <img src="https://img.shields.io/github/stars/DogusTech/turaen?style=social" height="17" align="texttop"/> [Turaen](https://github.com/DogusTech/turaen) - a Windows coding agent that uses local Ollama models to edit files, run PowerShell commands, and review diffs
```

- [x] [**e2b-dev/awesome-ai-agents**](https://github.com/e2b-dev/awesome-ai-agents#open-source-projects) (Dec 5). The README accepts a PR or an intake form; use one, not both. Insert under Open-source projects alphabetically after Teenage AGI, and mirror the existing index if applicable. Title: `List Turaen under open-source agents`.

```markdown
## [Turaen](https://github.com/DogusTech/turaen)
Local-first coding agent for Windows

<details>

- Runs local models through Ollama and executes commands in PowerShell.
- Shows the repository diff so the developer can review multi-file edits.
- [Website](https://turaen.com)

</details>
```

- [x] **Remote MCP submission done:** [punkpeye/awesome-remote-mcp-servers#8736](https://github.com/punkpeye/awesome-remote-mcp-servers/pull/8736) adds Turaen under Developer Tools. Verified Dec 16: DogusTech starred the repository, `check-submission` passed, and the PR has the `endpoint-ok` and `has-connector` labels. Open, not merged.

### Recent technical threads: review before replying

Ranked by how concrete a useful next step is. Dates are last updates. These are user reports, not verified billing defects. Searches for Windows + Ollama edit failures did not yield a verified recent match in the sampled repositories; the Windows reports below concern cloud-agent usage, not Ollama corruption. No product links in support replies.

1. [ ] [cline/cline#4389](https://github.com/cline/cline/issues/4389) · Nov 14 · large file makes retry ineffective. **Draft:** “A useful regression fixture would put the target symbol near the end of a generated 350 KB file. After an oversized read fails, can the same task recover by requesting just that symbol’s line range, without resending the rejected payload?”
2. [ ] [anthropics/claude-code#116387](https://github.com/anthropics/claude-code/issues/116387) · Dec 11 · project gets more expensive after a week. **Draft:** “Try the same read-only question in a fresh conversation inside the existing project, keeping the model and checkout fixed. Comparing first-turn input with the older conversation would help separate conversation history from context loaded at project startup.”
3. [ ] [openai/codex#56927](https://github.com/openai/codex/issues/56927) · Nov 28 · expensive `/goal` loop without a working resume. **Draft:** “For the simulation-only case, a small acceptance test could stop the pipeline after one item, restart it, and assert every item appears exactly once in the output. That gives `/goal` a single observable stopping condition without requiring a production run.”
4. [ ] [openai/codex#44884](https://github.com/openai/codex/issues/44884) · Oct 21 · repeated cached context across tool calls. **Draft:** “Your distinction between cached-input volume and billed usage is important. It would be useful to plot median cached input per request immediately before and after each compaction, separating parent and child sessions; that could show whether the large prefix actually shrinks.”
5. [ ] [openai/codex#64222](https://github.com/openai/codex/issues/64222) · Nov 26 · herd wait loop. **Draft:** “Does an idle worker generate a model request at every poll, or only when its status changes? A short synthetic run with timestamps for polls, status transitions, and model requests would distinguish an expensive wait loop from expensive work by the child.”
6. [ ] [openai/codex#67988](https://github.com/openai/codex/issues/67988) · Dec 15 · Windows dashboard shows zero despite activity. **Draft:** “Since you already collected local history, I’d reduce one zero-token day to three UTC timestamps: first completed request, allowance change, and dashboard refresh. That gives support a small interval to reconcile without publishing archived conversations.”
7. [ ] [openai/codex#67942](https://github.com/openai/codex/issues/67942) · Dec 16 · model comparison against weekly percentage. **Draft:** “Your paired workload controls for considerably more than wall-clock time. One uncertainty worth labeling is rounding at each one-point boundary: reporting a range from the first to last complete boundary would make the comparison easier to interpret without spending more quota.”
8. [ ] [openai/codex#65643](https://github.com/openai/codex/issues/65643) · Dec 8 · interrupted Windows C++ work repeatedly pays setup cost. **Draft:** “For the interrupted build, I’d checkpoint just the commit, exact build target, first failing diagnostic, and next command. Measuring how many calls it takes the next session to reach that same diagnostic would isolate restart overhead from the actual fix.”
9. [ ] [anthropics/claude-code#114215](https://github.com/anthropics/claude-code/issues/114215) · Dec 5 · nonzero usage immediately after reset. **Draft:** “For support, label each percentage as *used* or *remaining* and include the reset timestamp shown for each window separately. That makes it possible to distinguish carryover from different reset times without running another paid request.”
10. [ ] [anthropics/claude-code#109079](https://github.com/anthropics/claude-code/issues/109079) · Dec 7 · unexpected credit charge. **Draft:** “No need to reproduce this at your own expense. I’d remove the account email from the public report and ask billing support privately to reconcile the credit ledger against the session’s 38-second UTC interval; local token counts alone can’t establish the charge.”

## 2. Directory handoff

| Directory | Browser state | Founder action |
| --- | --- | --- |
| [SaaSHub](https://www.saashub.com/services/submit) | Website URL filled and verified; no other listing fields shown at this step. Did not continue or agree to terms. | Submit personally as requested by the site. Consider Aider and Cline as comparable tools; product verification uses a domain email. |
| [AlternativeTo](https://alternativeto.net/software/add/) | Redirected to login before the editor. No fields filled. | Sign in and check the directory for an existing listing before adding. |
| [Peerlist](https://peerlist.io/launchpad) | Launch opened a login dialog. No fields filled. | Sign in with the founder profile. Launchpad advertises Monday 00:00–23:59 UTC launches. |

**Copy for the free listing forms:** Name: **Turaen** · Tagline: **Local-first autonomous coding agent for Windows** · Website: https://turaen.com · MCP: https://turaen.com/mcp

Description: Turaen uses local Ollama models to edit a Git repository on Windows, run PowerShell commands, and show the resulting diff. Local Ollama usage is free. Its public MCP endpoint helps clients assess model fit and plan verification steps.

## 3. LinkedIn: founder review only

Each linked public professional profile is the source for the project note. Matches are based on indexed profile descriptions, not private profiles, conversations, or an assumption that someone uses Windows. The first three have the closest overlap. Check a box to approve the copy locally; it does not send a message. Open the profile and send manually only if the project is still relevant. No follow-up sequence.

1. [ ] [Rahul Ghosh](https://in.linkedin.com/in/rahul-ghosh-rg0371) — Ira, a Windows voice assistant with a Qwen planner on Ollama. **Draft:** “I saw that Ira uses Qwen through Ollama to turn voice requests into Windows actions; I’m working on the narrower case where the action is a code edit. I built Turaen with a free local Windows tier that shows the PowerShell result and the diff, if you ever want to compare how the two planners behave.”
2. [ ] [Maanav Vyom](https://in.linkedin.com/in/maanav-vyom-b4b887330) — Windows desktop companion with explicit local memory and selectable Ollama routing. **Draft:** “I liked that Maanav AI makes local memory explicit rather than asking people to guess what the assistant remembers. I build Turaen, a Windows coding agent with a free Ollama tier, and I’d be happy to compare notes on making local versus cloud execution clear in a desktop UI.”
3. [ ] [Shantanu Sharma](https://in.linkedin.com/in/shantanusharma-ai) — local LangGraph PR reviewer with Pydantic findings and review memory. **Draft:** “Your reviewer keeps structured findings across PRs; I’m tackling the other side of that handoff, where an agent changes the code and has to show what happened. My project is Turaen, and its free Windows tier can produce a real patch with Ollama if you ever need a test input for the reviewer.”
4. [ ] [Chun-Jui Chen](https://tw.linkedin.com/in/chun-jui-chen-b6a920441) — on-prem IC document review pipeline on a 6 GB GPU. **Draft:** “Your pre-tapeout review pipeline caught my eye because you gave the GPU memory budget, not just the model name. I build Turaen, a Windows coding agent with a free local tier, and its public MCP model-fit tool might be an interesting comparison with what actually fit on your 2060.”
5. [ ] [Devanshi M.](https://in.linkedin.com/in/devanshimandaliya) — offline document Q&A with local inference and source attribution. **Draft:** “In your offline Q&A project, source attribution gives the reader something concrete to check; the coding equivalent I care about is the actual diff. That’s what I built into Turaen’s free local Windows tier, if you ever want an Ollama coding setup alongside your document pipeline.”
6. [ ] [Charl Botha](https://www.linkedin.com/in/charl-botha) — desktop orchestrator coordinating local models on two Raspberry Pis. **Draft:** “The two-Pi setup on your profile is a neat way to see what each local worker actually did. I built Turaen for the single-Windows-machine case; its local Ollama tier is free, and the MCP verification planner is available separately if that part is more useful.”
7. [ ] [Shahlan Hassan](https://in.linkedin.com/in/shahlanhassanm) — on-prem text-to-SQL evaluated against executed queries. **Draft:** “I noticed you report execution accuracy for text-to-SQL rather than treating plausible SQL as a success. I’m using the same distinction for code edits in Turaen’s free local Windows tier: an Ollama-generated patch and the result of running its test are separate evidence.”
8. [ ] [CL Narayanan](https://in.linkedin.com/in/cl-narayanan-a38598249) — large-PDF QA with FAISS, FastAPI, and offline inference. **Draft:** “Your FAISS and FastAPI setup for long PDFs made me think of a small regression fixture: the same question before and after a chunking change. If you ever work on that backend from Windows, I built Turaen’s free local Ollama tier to run exactly that kind of test beside the proposed diff.”
9. [ ] [Selvam G](https://in.linkedin.com/in/selvamg-) — document RAG that validates evidence and streams progress. **Draft:** “The useful detail in your RAG pipeline is that evidence validation is its own step, separate from streaming a convincing answer. I build Turaen, a free-to-run local Windows coding agent with Ollama, where the comparable step is checking the patch against a real terminal result.”
10. [ ] [Cristobal C.](https://cl.linkedin.com/in/cristobalch/en) — local Ollama microservices and FastAPI computer vision. **Draft:** “Your combination of Ollama microservices and a FastAPI vision endpoint is why I thought of the model-fit tool at https://turaen.com/mcp. It’s part of Turaen, the Windows coding agent I build; the local tier is free, and you can inspect the MCP tools without installing the desktop app.”
11. [ ] [Geeta Mamde](https://in.linkedin.com/in/geeta-mamde) — natural-language SQL agents and multi-model routing. **Draft:** “For your SQL router, an interesting test would be whether two model routes produce the same result rows rather than the same query text. I built Turaen with a free local Windows tier for editing and running small Python fixtures like that against Ollama.”
12. [ ] [Dinesh Singh](https://in.linkedin.com/in/dinesh-singh-1e324f5) — FastAPI/Pydantic backends and an upstream CRoaring contribution. **Draft:** “Your CRoaring contribution stood out alongside the FastAPI work because an upstream patch has to make sense to a reviewer who never saw the prompt. I build Turaen, a Windows coding agent whose free local tier pairs Ollama edits with a readable diff and terminal output; sharing in case that fits a future contribution.”
13. [ ] [Ryan G.](https://www.linkedin.com/in/rgreen1207) — WebSocket-enabled FastAPI import and deduplication pipeline. **Draft:** “The unchanged-record path in your import pipeline sounds like a useful regression case: replay the same input and verify no second write occurs. If you maintain a Windows dev setup, I built Turaen’s free local tier to let Ollama edit that kind of test and run it against a fixture.”
14. [ ] [Logan Markewich](https://ca.linkedin.com/in/logan-markewich) — LlamaIndex Workflows, AgentWorkflow, and Python package CI. **Draft:** “Your Workflows work made me think about what a coding agent should return at the end of a step: a proposed verification plan is not the same as a passing test. I build Turaen, which has a free local Windows tier, and exposed the planning part at https://turaen.com/mcp if that distinction is useful in a workflow example.”
15. [ ] [Sydney Runkle](https://www.linkedin.com/in/sydney-runkle) — Python developer tooling around DeepAgents, LangGraph, and Pydantic. **Draft:** “I saw your work on DeepAgents after Pydantic and thought you might appreciate a concrete Windows test case: a tool call succeeds, but the command it launched exits nonzero. I’m building Turaen, a Windows coding agent with a free local Ollama tier, and would be glad to compare how we surface that distinction to developers.”
