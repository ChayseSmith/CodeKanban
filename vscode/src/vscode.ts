// @ts-expect-error acquireVsCodeApi is provided by VSCode webview runtime
const api = acquireVsCodeApi();

let boardId: string | undefined;
export const setMessageBoardId = (id: string | undefined) => {
  boardId = id;
};

export const vscode = {
  postMessage(message: { type: string; [key: string]: unknown }) {
    api.postMessage(boardId ? { boardId, ...message } : message);
  },
};
