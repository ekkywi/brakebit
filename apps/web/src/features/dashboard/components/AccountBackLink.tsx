import Link from "next/link";

type Props = {
  href: string;
  label: string;
};

/** Plain back control for account sheets. Keeps the same footprint as other sm buttons. */
export function AccountBackLink({ href, label }: Props) {
  return (
    <Link
      href={href}
      className="btn btn-secondary btn-sm inline-flex min-h-11 w-fit items-center"
    >
      {label}
    </Link>
  );
}
