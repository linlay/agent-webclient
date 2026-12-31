/** @jest-environment jsdom */
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { AttachmentCard } from './AttachmentCard';
import { message } from 'antd';
import { resolveDesktopContextMenuTargetAt } from '@/shared/data/desktop/desktopContextMenu';
import { saveResponse } from '@/shared/data/saveFile';
import { useAuthenticatedResourceUrl } from '@/shared/ui/useAuthenticatedResourceUrl';
jest.mock('@/shared/data/saveFile', () => ({ saveResponse: jest.fn(async () => ({ status: 'saved' })) }));
const open = jest.fn();
jest.mock('@/features/surfaces/hooks/useOpenTarget', () => ({ useOpenTarget: () => open }));
jest.mock('@/app/state/AppContext', () => ({ useAppState: () => ({ chatId: 'chat-1', chats: [] }) }));
jest.mock('@/shared/ui/useAuthenticatedResourceUrl', () => ({ useAuthenticatedResourceUrl: jest.fn(() => ({ url: '', loading: false, error: null })) }));
describe('uploaded attachment activation', () => {
 let root: Root, container: HTMLDivElement;
 beforeEach(() => {
  (globalThis as any).IS_REACT_ACT_ENVIRONMENT = true;
  jest.clearAllMocks();
  container = document.createElement('div');document.body.appendChild(container);root = createRoot(container);
 });
 afterEach(async () => { await act(async () => root.unmount());container.remove();jest.restoreAllMocks();delete (globalThis as any).IS_REACT_ACT_ENVIRONMENT; });
 it('opens and downloads the published Markdown copy from the owning Chat', async () => {
  const url = '@chat/artifacts/run-1/draft.md';
  const attachment = { name: 'draft.md', type: 'file', mimeType: 'text/markdown', url };
  await act(async () => root.render(React.createElement(AttachmentCard, {
   attachment, artifactId: 'published-1', variant: 'composer', surfaceContext: { chatId: 'origin' },
  })));
  const card = container.querySelector('[role="button"]') as HTMLElement;
  await act(async () => card.click());
  expect(open).toHaveBeenCalledWith(expect.objectContaining({
   kind: 'artifact', artifactId: 'published-1', chatId: 'origin',
   resourceTarget: expect.objectContaining({ documentKind: 'document-markdown', url, downloadUrl: url }),
  }));
  const response = { ok: true, text: async () => '# Hello' };
  const previous = globalThis.fetch;
  const fetch = jest.fn().mockResolvedValue(response);
  globalThis.fetch = fetch;
  try {
   const menu = resolveDesktopContextMenuTargetAt(0, 0, { elementFromPoint: () => card });
   await act(async () => { await menu?.handlers['download-resource']?.(); });
   expect(fetch).toHaveBeenCalledWith('/api/resource?file=origin%2Fartifacts%2Frun-1%2Fdraft.md&download=1', expect.anything());
   expect(saveResponse).toHaveBeenCalledWith(response, expect.objectContaining({ filename: 'draft.md' }));
  } finally {
   globalThis.fetch = previous;
  }
 });
 it('opens the durable reference instead of a thumbnail and never toggles the viewer closed', async () => {
  await act(async () => root.render(React.createElement(AttachmentCard, {
   attachment: { id: 'upload-1', name: '照片.png', url: '照片.png', previewUrl: 'blob:temporary', type: 'image' }, variant: 'timeline',
  })));
  const card=container.querySelector('[role="button"]') as HTMLElement;
  await act(async () => { card.click();card.click(); });
  expect(open).toHaveBeenCalledTimes(2);
  expect(open).toHaveBeenLastCalledWith(expect.objectContaining({ kind: 'reference', referenceId: 'upload-1', chatId: 'chat-1', toggle: false, resourceTarget: expect.objectContaining({ url: '照片.png' }) }));
 });
 it('shows a missing address error instead of silently disabling historical cards', async () => {
  const error=jest.spyOn(message,'error').mockImplementation(() => (()=>{}) as never);
  await act(async () => root.render(React.createElement(AttachmentCard, { attachment: { id:'old', name:'notes.txt' }, variant:'timeline' })));
  await act(async () => (container.querySelector('[role="button"]') as HTMLElement).click());
  expect(error).toHaveBeenCalled();expect(open).not.toHaveBeenCalled();
  expect(useAuthenticatedResourceUrl).toHaveBeenLastCalledWith('', 'chat-1', {teamChat:false});
 });
 it.each(['composer', 'timeline'] as const)('uses the default layout without density classes in %s', async (variant) => {
  await act(async () => root.render(React.createElement(AttachmentCard, {
   attachment:{id:'r',name:'notes.txt',url:'notes.txt'},variant,
  })));
  const card=container.querySelector('.attachment-card')!;
  expect(card.classList.contains(`attachment-card-${variant}`)).toBe(true);
  expect(card.classList.contains('attachment-card-compact')).toBe(false);
  expect(card.classList.contains('attachment-card-default')).toBe(false);
  expect(card.querySelector('.attachment-card-file-shell')).not.toBeNull();
  expect(card.querySelector('img')?.getAttribute('width')).toBe('20');
 });
 it('does not open the preview when removing an attachment with the keyboard', async () => {
  const remove=jest.fn();
  await act(async () => root.render(React.createElement(AttachmentCard, { attachment:{id:'r',name:'表单.docx',url:'表单.docx'},variant:'composer',onRemove:remove })));
  const icon=container.querySelector('.attachment-card-file-shell img')!;
  expect(icon.getAttribute('width')).toBe('20');
  expect(icon.getAttribute('height')).toBe('20');
  const button=container.querySelector('button')!;
  await act(async () => { button.dispatchEvent(new KeyboardEvent('keydown',{key:'Enter',bubbles:true}));button.click(); });
  expect(remove).toHaveBeenCalledTimes(1);expect(open).not.toHaveBeenCalled();
 });
});
