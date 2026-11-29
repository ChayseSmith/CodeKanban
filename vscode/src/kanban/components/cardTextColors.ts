import { css } from 'styled-components';

// Scope card copy to the live VS Code theme without changing surrounding controls.
export const cardTextColors = css`
  --card-text-color: var(--vscode-textLink-foreground, var(--vscode-focusBorder, var(--primary-color)));
  --text-color: var(--card-text-color);
  --secondary-text-color: var(--card-text-color);
  --main-color: var(--card-text-color);
  color: var(--card-text-color);
`;
