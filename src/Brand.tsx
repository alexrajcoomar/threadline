export function Brand({ onClick }: { onClick?: () => void }) {
  return (
    <button className="brand" onClick={onClick} type="button">
      <svg
        width="36"
        height="30"
        viewBox="0 0 36 30"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.6"
        aria-hidden="true"
      >
        <path d="M1 4C17 4 16 15 34 15M1 10C16 10 16 15 34 15M1 16H34M1 22C16 22 16 15 34 15" />
        <path d="M1 28C17 28 16 15 34 15" stroke="#e04a1c" />
      </svg>
      Threadline
    </button>
  )
}
