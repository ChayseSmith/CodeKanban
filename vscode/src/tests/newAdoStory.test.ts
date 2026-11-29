import { beforeEach, expect, it, vi } from 'vitest';
import { openNewAdoStory, newAdoStorySetting } from '../newAdoStory';
import * as mock from './vscodeMock';
beforeEach(() => {
  vi.clearAllMocks();
  for (const key of Object.keys(mock.configuration)) delete mock.configuration[key];
  mock.window.showInformationMessage.mockResolvedValue(undefined);
  mock.env.openExternal.mockReset().mockResolvedValue(true);
});
it('opens the configured creation URL and uses setting changes immediately', async () => {
  mock.configuration[newAdoStorySetting] = ' https://dev.azure.com/org/project/_workitems/create/User%20Story ';
  await openNewAdoStory(mock.Uri.parse('file:///workspace/.todo.kanban') as never);
  expect(mock.env.openExternal).toHaveBeenLastCalledWith(
    mock.Uri.parse('https://dev.azure.com/org/project/_workitems/create/User%20Story')
  );
  mock.configuration[newAdoStorySetting] = 'https://example.com/new-story';
  await openNewAdoStory();
  expect(mock.env.openExternal).toHaveBeenLastCalledWith(mock.Uri.parse('https://example.com/new-story'));
});
it('offers settings when unconfigured without opening a browser', async () => {
  mock.window.showInformationMessage.mockResolvedValueOnce('Open Settings');
  await openNewAdoStory();
  expect(mock.commands.executeCommand).toHaveBeenCalledWith('workbench.action.openSettings', newAdoStorySetting);
  expect(mock.env.openExternal).not.toHaveBeenCalled();
});
it.each(['not a url', 'javascript:alert(1)', 'file:///workspace/private'])(
  'rejects invalid creation URL %s',
  async (value) => {
    mock.configuration[newAdoStorySetting] = value;
    await openNewAdoStory();
    expect(mock.window.showErrorMessage).toHaveBeenCalled();
    expect(mock.env.openExternal).not.toHaveBeenCalled();
  }
);
it('reports when the configured page cannot be opened', async () => {
  mock.configuration[newAdoStorySetting] = 'https://example.com/new';
  mock.env.openExternal.mockResolvedValueOnce(false);
  await openNewAdoStory();
  expect(mock.window.showErrorMessage).toHaveBeenCalledWith('The New ADO User Story URL could not be opened.');
});
