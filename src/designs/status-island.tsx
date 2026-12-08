import { useLayoutEffect, useRef, type ButtonHTMLAttributes, type CSSProperties, type ReactNode } from "react";
import "./status-island.css";
import "./spinner.css";

/* state is "rest", "busy" or "done". You decide when it changes; the island reshapes
   itself to fit. time is how long it takes to fill, in milliseconds.

   <StatusIsland state={state} onClick={deploy} rest="main" busy="Deploying to production" done="Live" /> */
export type EstadoIlha = "rest" | "busy" | "done";
type Props = Omit<ButtonHTMLAttributes<HTMLButtonElement>, "children"> & { state?: EstadoIlha; rest?: ReactNode; busy?: ReactNode; done?: ReactNode; time?: number; tone?: "ok" | "erro" | "info" };
// tone (acrescentado aqui): troca o ✓ verde por ✕ vermelho (erro) ou "i" azul (info)
const ICONE = { ok: "M3.500 8.500l3 3 6-7", erro: "M4.500 4.500l7 7M11.500 4.500l-7 7", info: "M8 7.500v4M8 4.600v.1" };

export function StatusIsland({ state = "rest", rest, busy, done, time = 2600, tone = "ok", ...props }: Props) {
  const island = useRef<HTMLButtonElement>(null);

  useLayoutEffect(() => {
    const fit = () => {
      const part = island.current?.querySelector<HTMLElement>('[data-for="' + state + '"]');
      if (part) island.current!.style.setProperty("--dh-island-width", part.offsetWidth + "px");
    };
    fit();
    document.fonts?.ready.then(fit);
  }, [state, rest, busy, done]);

  return (
    <button className="dh-island" type="button" data-state={state} data-tone={tone} aria-live="polite" ref={island} style={{ "--dh-island-time": time + "ms" } as CSSProperties} {...props}>
      <span data-for="rest">{rest}</span>
      <span data-for="busy">
        <span className="dh-spinner" />
        {busy}
      </span>
      <span data-for="done">
        <i>
          <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
            <path d={ICONE[tone]} />
          </svg>
        </i>
        {done}
      </span>
    </button>
  );
}
