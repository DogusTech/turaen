import { FAQ_ITEMS } from "./data"
import { CloudIcon, CpuIcon, ShieldIcon } from "./icons"

/**
 * FAQ & Local Privacy Architecture.
 *
 * Concise, high-signal answers rendered as light, scannable cards — no heavy
 * walls of text. The same copy is mirrored into the page's FAQPage JSON-LD.
 */
export function FaqSection() {
  return (
    <section id="faq" className="tl-section">
      <div className="turaen-landing__wrap">
        <div className="tl-section__head">
          <span className="tl-kicker">FAQ</span>
          <h2 className="tl-h2">Local privacy, answered plainly</h2>
          <p className="tl-sub">
            The questions developers ask before installing: where compute runs, what
            leaves your machine, and what it costs to get started.
          </p>
        </div>

        <div className="tl-privacy">
          <span className="tl-privacy__pill"><CpuIcon />Local Ollama · zero egress</span>
          <span className="tl-privacy__pill"><ShieldIcon />No account for local work</span>
          <span className="tl-privacy__pill"><CloudIcon />Cloud is opt-in per action</span>
        </div>

        <div className="tl-faq">
          {FAQ_ITEMS.map((item) => (
            <article key={item.question} className="tl-faq__card">
              <h3 className="tl-faq__q">{item.question}</h3>
              <p className="tl-faq__a">{item.answer}</p>
            </article>
          ))}
        </div>
      </div>
    </section>
  )
}
