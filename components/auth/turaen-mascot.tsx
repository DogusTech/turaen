/**
 * TuraenMascot — the cute, round, glossy 3D-styled robot mascot that anchors the
 * focal point of the deep-indigo/violet split auth panel.
 *
 * It is built entirely from layered CSS/SVG (no raster assets): radial lighting
 * gives the body volume, a top specular highlight and rim light sell the glass
 * shell, and the eyes are animated to blink naturally on a slow loop. A soft
 * ground shadow and ambient indigo/violet/cyan glow sit beneath the bob motion,
 * echoing GitHub's 3D mascot aesthetic. Every animation is disabled under
 * `prefers-reduced-motion` (see `.ta-mascot` rules in app/turaen/auth.css).
 *
 * Presentational only — it takes no props and renders inline SVG markup so it
 * stays tree-shakeable and hydration-safe.
 */
export function TuraenMascot() {
  return (
    <div className="ta-mascot" aria-hidden="true">
      <span className="ta-mascot__glow" />
      <span className="ta-mascot__shadow" />

      <div className="ta-mascot__float">
        <svg
          className="ta-mascot__svg"
          viewBox="0 0 220 220"
          width="220"
          height="220"
          role="img"
          xmlns="http://www.w3.org/2000/svg"
        >
          <defs>
            {/* Body volume: bright top-left highlight fading into deep violet. */}
            <radialGradient id="taMascotBody" cx="38%" cy="30%" r="82%">
              <stop offset="0%" stopColor="#c9befc" />
              <stop offset="34%" stopColor="#8f78ee" />
              <stop offset="68%" stopColor="#5b3fb4" />
              <stop offset="100%" stopColor="#2a1a5e" />
            </radialGradient>
            {/* Glassy specular highlight near the crown. */}
            <radialGradient id="taMascotSpec" cx="40%" cy="26%" r="40%">
              <stop offset="0%" stopColor="#ffffff" stopOpacity="0.92" />
              <stop offset="55%" stopColor="#ffffff" stopOpacity="0.14" />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
            {/* Bottom-left indigo bounce light. */}
            <radialGradient id="taMascotBounce" cx="26%" cy="88%" r="58%">
              <stop offset="0%" stopColor="#4fd1ff" stopOpacity="0.5" />
              <stop offset="60%" stopColor="#4fd1ff" stopOpacity="0.08" />
              <stop offset="100%" stopColor="#4fd1ff" stopOpacity="0" />
            </radialGradient>
            {/* Face screen: darker recessed glass. */}
            <radialGradient id="taMascotFace" cx="50%" cy="34%" r="72%">
              <stop offset="0%" stopColor="#2a2154" />
              <stop offset="70%" stopColor="#150f34" />
              <stop offset="100%" stopColor="#0c0823" />
            </radialGradient>
            {/* Glowing eye cores. */}
            <radialGradient id="taMascotEye" cx="42%" cy="34%" r="70%">
              <stop offset="0%" stopColor="#ffffff" />
              <stop offset="52%" stopColor="#8ff0ff" />
              <stop offset="100%" stopColor="#3ec8ff" />
            </radialGradient>
            <filter id="taMascotEyeGlow" x="-80%" y="-80%" width="260%" height="260%">
              <feGaussianBlur stdDeviation="3.2" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Body — a plump round shell. */}
          <circle cx="110" cy="118" r="86" fill="url(#taMascotBody)" />
          <circle cx="110" cy="118" r="86" fill="url(#taMascotBounce)" />
          {/* Glass shell rim light. */}
          <circle
            cx="110"
            cy="118"
            r="85"
            fill="none"
            stroke="#f3efff"
            strokeOpacity="0.5"
            strokeWidth="1.4"
          />
          {/* Crown specular highlight. */}
          <ellipse cx="82" cy="62" rx="42" ry="30" fill="url(#taMascotSpec)" />
          <ellipse cx="84" cy="52" rx="15" ry="8" fill="#ffffff" opacity="0.72" />

          {/* Antenna with a glowing bulb. */}
          <path
            d="M110 34c0-13 9-22 21-22"
            fill="none"
            stroke="#cbc0ff"
            strokeWidth="4"
            strokeLinecap="round"
            opacity="0.9"
          />
          <circle
            cx="133"
            cy="12"
            r="10"
            fill="url(#taMascotEye)"
            filter="url(#taMascotEyeGlow)"
            className="ta-mascot__bulb"
          />

          {/* Ear pucks. */}
          <circle cx="24" cy="118" r="13" fill="#493286" />
          <circle cx="24" cy="118" r="13" fill="none" stroke="#d9cfff" strokeOpacity="0.45" strokeWidth="1.2" />
          <circle cx="196" cy="118" r="13" fill="#493286" />
          <circle cx="196" cy="118" r="13" fill="none" stroke="#d9cfff" strokeOpacity="0.45" strokeWidth="1.2" />

          {/* Face screen. */}
          <rect x="46" y="74" width="128" height="92" rx="46" fill="url(#taMascotFace)" />
          <rect
            x="46"
            y="74"
            width="128"
            height="92"
            rx="46"
            fill="none"
            stroke="#8f78ee"
            strokeOpacity="0.5"
            strokeWidth="1.4"
          />

          {/* Eyes — the group blinks (scaleY squashed) on a natural loop. */}
          <g className="ta-mascot__eyes" filter="url(#taMascotEyeGlow)">
            <ellipse cx="85" cy="116" rx="13" ry="16" fill="url(#taMascotEye)" />
            <ellipse cx="135" cy="116" rx="13" ry="16" fill="url(#taMascotEye)" />
          </g>
          {/* Fixed catchlights so the eyes keep a highlight between blinks. */}
          <circle cx="89" cy="110" r="3.4" fill="#ffffff" opacity="0.95" />
          <circle cx="139" cy="110" r="3.4" fill="#ffffff" opacity="0.95" />

          {/* Soft smile. */}
          <path
            d="M96 146c5 7 23 7 28 0"
            fill="none"
            stroke="#a99bf0"
            strokeOpacity="0.85"
            strokeWidth="3.2"
            strokeLinecap="round"
          />

          {/* Chest light + cheek blush. */}
          <circle cx="110" cy="186" r="5" fill="#7fe0ff" className="ta-mascot__core" />
          <ellipse cx="62" cy="150" rx="10" ry="6" fill="#ff9fe0" opacity="0.35" />
          <ellipse cx="158" cy="150" rx="10" ry="6" fill="#ff9fe0" opacity="0.35" />
        </svg>
      </div>
    </div>
  )
}
