/** Dapty: the app's own mark with two eyes looking out of the D. */
export function DaptyFace({ size = 40, thinking = false }: { size?: number; thinking?: boolean }) {
  return (
    <svg className={`dapty-face${thinking ? ' thinking' : ''}`} width={size} height={size} viewBox="12 12 84 84" aria-hidden>
      <path fill="#0b0b10" d="M44.2 32 66.9 32 78.6 43.6 73.4 64.4 61 73.8 33.8 73.8Z" />
      <path fill="#7c3aed" d="M47.29,20.09 L74.01,20.09 L92,38.59 L84.31,69.41 L61.21,87.91 L44.77,87.91 L47.84,75.58 L58.12,75.58 L73.27,64.27 L78.39,43.73 L66.82,32.42 L44.22,32.42 Z" />
      <path fill="#22d3ee" d="M32.91,20.09 L47.29,20.09 L33.97,73.52 L91.51,73.52 L81.76,87.91 L16,87.91 Z" />
      <g className="dapty-eyes" fill="#fff">
        <path d="M50.4 43.5H57L53.2 59H46.6Z" />
        <path d="M64.4 43.5H71L67.2 59H60.6Z" />
      </g>
    </svg>
  );
}
