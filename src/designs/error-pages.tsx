import "./error-pages.css";

// Design "Error pages" do designs.here. No site real fica uma página por vez (sem a chave de troca da prévia).
export type AcaoErro = { label: string; href: string; quiet?: boolean; onClick?: () => void };

/* One error page: a big quiet figure, a title, one line and its actions.
   The first action is the main one unless it is marked quiet. */
export function ErrorPage({ code, title, text, actions = [] }: { code: string; title: string; text: string; actions?: AcaoErro[] }) {
  return (
    <div className="dh-oops-page">
      <p className="dh-oops-code" aria-hidden="true">{code}</p>
      <h2>{title}</h2>
      <p>{text}</p>
      <div className="dh-oops-actions">
        {actions.map((action, index) => (
          <a
            className={index === 0 && !action.quiet ? "dh-oops-main" : undefined}
            href={action.href}
            key={action.label}
            onClick={action.onClick ? (e) => { e.preventDefault(); action.onClick!(); } : undefined}
          >
            {action.label}
          </a>
        ))}
      </div>
    </div>
  );
}

export function ErrorCard(props: Parameters<typeof ErrorPage>[0]) {
  return (
    <section className="dh-oops">
      <div className="dh-oops-card">
        <div />
        <ErrorPage {...props} />
      </div>
    </section>
  );
}
