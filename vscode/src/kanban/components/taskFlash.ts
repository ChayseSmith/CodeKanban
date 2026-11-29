import { css } from 'styled-components';

export const taskFlash = css<{ $flash?: number }>`
  animation: ${({ $flash }) => ($flash ? `task-flash-${$flash % 2 ? 'a' : 'b'} 650ms ease-out` : 'none')};
  @keyframes task-flash-a {
    from {
      outline: 2px solid var(--vscode-focusBorder, #409eff);
      background-color: var(--vscode-editor-findMatchHighlightBackground, #409eff55);
    }
    to {
      outline-color: transparent;
    }
  }
  @keyframes task-flash-b {
    from {
      outline: 2px solid var(--vscode-focusBorder, #409eff);
      background-color: var(--vscode-editor-findMatchHighlightBackground, #409eff55);
    }
    to {
      outline-color: transparent;
    }
  }
  @media (prefers-reduced-motion: reduce) {
    animation-timing-function: step-end;
  }
`;
