export function CtaButton({ href }: { href: string }) {
  return (
    <button className="pill">
      <a href={href}>Start nu</a>
    </button>
  );
}
