type PagePlaceholderProps = {
  title: string;
  description: string;
  status: string;
};

export function PagePlaceholder({
  title,
  description,
  status,
}: PagePlaceholderProps) {
  return (
    <article className="px-4 py-8 md:px-8">
      <p className="font-mono text-[11px] leading-4 tracking-[0.08em] text-muted">
        PLACEHOLDER
      </p>
      <h1 className="mt-2 text-xl font-medium leading-7 tracking-tight text-ink">
        {title}
      </h1>
      <p className="mt-2 max-w-xl text-sm leading-6 text-muted">{description}</p>
      <p className="mt-8 border-t border-line pt-4 font-mono text-[12px] leading-4 text-muted">
        {status}
      </p>
    </article>
  );
}
