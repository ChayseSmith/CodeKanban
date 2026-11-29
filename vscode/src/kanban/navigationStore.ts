import { atom, useAtom } from 'jotai';
import { type BoardNavigation } from '../boardNavigation';
import { type SidebarSections } from '../boardCatalog';

const navigationAtom = atom<{ navigation?: BoardNavigation; loading: boolean }>({ loading: false });
export const useBoardNavigation = () => useAtom(navigationAtom);
const sectionsAtom = atom<SidebarSections>({ board: false, tasks: false });
export const useSidebarSections = () => useAtom(sectionsAtom);

const attentionAtom = atom<{ listId: string; cardId: string; token: number; reveal?: boolean } | undefined>(undefined);
export const useBoardAttention = () => useAtom(attentionAtom);

const preferenceSessionsAtom = atom<{ keys: string[]; boardId?: string }>({ keys: [] });
export const usePreferenceSessions = () => useAtom(preferenceSessionsAtom);
