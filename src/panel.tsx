import type { ReactNode } from 'jsx-dom/min';

const STYLE = `
  :host { all: initial; }
  dialog {
    position: fixed; inset: auto 20px 20px auto; margin: 0; z-index: 2147483647; box-sizing: border-box;
    width: min(380px, calc(100vw - 40px)); max-height: calc(100vh - 40px); overflow-y: auto;
    padding: 20px; border: 1px solid #3a3a3e; border-radius: 14px; background: #1c1c1f;
    color: #f2f2f3; box-shadow: 0 12px 40px rgb(0 0 0 / .45);
    font: 14px/1.55 Pretendard, system-ui, -apple-system, "Noto Sans KR", sans-serif;
    word-break: keep-all;
  }
  h2 { margin: 0 0 8px; font-size: 16px; }
  p, output { display: block; margin: 0 0 10px; }
  ul { margin: 0 0 12px; padding-left: 18px; color: #c9c9ce; font-size: 13px; }
  li { margin-bottom: 4px; }
  div { display: flex; gap: 8px; justify-content: flex-end; margin-top: 14px; }
  button {
    padding: 9px 14px; border: 0; border-radius: 8px; background: #36363b; color: inherit;
    font: inherit; font-weight: 600; cursor: pointer;
  }
  button:hover { background: #45454b; }
  button.primary { background: #f2f2f3; color: #1c1c1f; }
  button.primary:hover { background: #fff; }
  button:focus-visible { outline: 2px solid #8ab4ff; outline-offset: 2px; }
`;

interface Action {
  label: string;
  onClick: () => void;
  primary?: boolean;
}

const host = document.createElement('div');
const root = host.attachShadow({ mode: 'closed' });

export const closePanel = () => host.remove();

export function showPanel(title: string, body: ReactNode, actions: Array<Action>): void {
  root.replaceChildren(
    <style>{STYLE}</style>,
    <dialog open aria-label={title}>
      <h2>{title}</h2>
      {body}
      <div>
        {actions.map(({ label, onClick, primary }) => (
          <button type="button" className={primary ? 'primary' : undefined} onClick={onClick}>
            {label}
          </button>
        ))}
      </div>
    </dialog>,
  );
  document.body.append(host);
}
