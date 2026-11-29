import { useCloudInfo } from './components/CloudControls';
import type { CloudInfo } from '../cloud/types';
import { acknowledgeTaskUpdates, applyPendingCardUpdates, applyPendingTaskUpdates, setTaskBoard } from './taskUpdates';
import * as React from 'react';
import { Route, useLocation, Routes, useNavigate } from 'react-router-dom';
import { vscode, setMessageBoardId } from '../vscode';
import { type BoardNavigation } from '../boardNavigation';
import { type CardTarget } from '../boardCatalog';
import { useBoardAttention, useSidebarSections, useBoardNavigation, usePreferenceSessions } from './navigationStore';
import { fromJson, archiveCard } from './models/kanban';
import { ArchiveCards } from './pages/ArchiveCards';
import { ArchiveLists } from './pages/ArchiveLists';
import { Board } from './pages/Board';
import { SidebarBoard } from './pages/SidebarBoard';
import { EditCard } from './pages/EditCard';
import { Filter } from './pages/Filter';
import { selectors, actions, setIsLoadingFromFile } from './store';

const App = () => {
  const [,setCloudInfo]=useCloudInfo();
  const location = useLocation();
  const state = location.state as { backgroundLocation?: Location };
  const navigate = useNavigate();
  const archiveLists = selectors.useArchiveLists();
  const archiveCards = selectors.useArchiveCards();
  const settings = selectors.useSettings();
  const setKanban = actions.useSetKanban();
  const setTitle = actions.useSetTitle();
  const [, setNavigation] = useBoardNavigation();
  const [, setSections] = useSidebarSections();
  const [, setPreferenceSessions] = usePreferenceSessions();
  const [, setAttention] = useBoardAttention();
  const attentionSequence = React.useRef(0);
  const sectionsLoaded = React.useRef(false);
  const boardId = React.useRef<string | undefined>(undefined);

  React.useEffect(() => {
    let updateSequence = 0;
    const onMessage = async (
      error: MessageEvent<{
        type: 'update' | 'work-item-moved' | 'task-updates-result';
        cloud?:CloudInfo;
        requestIds?: string[];
        success?: boolean;
        text: string;
        title: string;
        navigation?: BoardNavigation;
        openCard?: CardTarget;
        flashCard?: CardTarget;
        reminderSnoozeMinutes?: number;
        adoUrl?: string;
        checkDefaultLayout?: boolean;
        preferenceKeys?: string[];
        preferenceBoardId?: string;
      }>
    ) => {
      const message = error.data;
      switch (message.type) {
        case 'task-updates-result':
          updateSequence++;
          acknowledgeTaskUpdates(message.requestIds ?? []);
          if (!message.success) vscode.postMessage({ type: 'reload' });
          break;
        case 'work-item-moved': {
          navigate(mode === 'sidebar' ? '/sidebar' : '/', { replace: true });
          break;
        }
        case 'update': {
          if(message.cloud)setCloudInfo(message.cloud);
          const sequence = ++updateSequence;
          if (message.preferenceKeys) setPreferenceSessions({ keys: message.preferenceKeys, boardId: message.preferenceBoardId });
          const loaded = await fromJson(message.text);
          const incomingBoard = message.navigation?.boardId ?? message.preferenceBoardId;
          const k = applyPendingTaskUpdates(incomingBoard, loaded);
          if (sequence !== updateSequence) return;
          if (message.reminderSnoozeMinutes !== undefined)
            window.settings = { ...window.settings, reminderSnoozeMinutes: message.reminderSnoozeMinutes };
          if (message.adoUrl !== undefined) window.settings = { ...window.settings, adoUrl: message.adoUrl };
          if (message.navigation) {
            if (!sectionsLoaded.current) {
              setSections(message.navigation.sections ?? { board: false, tasks: false });
              sectionsLoaded.current = true;
            }
            const nextId = message.navigation.boardId;
            if (boardId.current !== undefined && nextId !== boardId.current) navigate('/sidebar', { replace: true });
            boardId.current = nextId;
            setMessageBoardId(nextId);
            setNavigation({ navigation: {
              ...message.navigation,
              catalog: message.navigation.catalog?.map((item) => ({ ...item, card: applyPendingCardUpdates(item.boardId, item.card) })),
            }, loading: false });
          }
          setTaskBoard(incomingBoard);
          setTitle(message.title);
          setIsLoadingFromFile(true);
          try {
            setKanban(k);
          } finally {
            setIsLoadingFromFile(false);
          }
          if (message.checkDefaultLayout) {
            const renderedBoardId = message.navigation?.boardId;
            // Allow React to commit and the browser to paint before opening the host prompt.
            requestAnimationFrame(() =>
              requestAnimationFrame(() => {
                if (sequence === updateSequence)
                  vscode.postMessage({ type: 'board-rendered', boardId: renderedBoardId });
              })
            );
          }
          if (message.flashCard && !message.flashCard.archived) {
            setAttention({ ...message.flashCard, token: ++attentionSequence.current });
          }
          if (message.openCard) {
            const target = message.openCard;
            navigate(
              `/list/${encodeURIComponent(target.listId)}/card/${encodeURIComponent(target.cardId)}${target.archived ? '?archived=1' : ''}`,
              {
                state: {
                  backgroundLocation: { pathname: '/sidebar', search: '', hash: '', key: 'sidebar', state: null },
                },
              }
            );
          }
        }
      }
    };

    window.addEventListener('message', onMessage);
    const g = globalThis as Record<string, unknown>;
    const mode = typeof g.codeKanbanMode === 'string' ? g.codeKanbanMode : 'editor';
    navigate(mode === 'sidebar' ? '/sidebar' : '/');
    vscode.postMessage({
      type: 'load',
    });
    return () => {
      window.removeEventListener('message', onMessage);
    };
  }, []);

  return (
    <>
      <Routes location={state?.backgroundLocation ?? location}>
        <Route path="/" element={<Board />} />
        <Route path="/sidebar" element={<SidebarBoard />} />
      </Routes>
      {(state?.backgroundLocation ?? location.pathname.startsWith('/list')) && (
        <Routes>
          <Route path="/archive/cards" element={<ArchiveCards cards={archiveCards} />} />
          <Route path="/archive/lists" element={<ArchiveLists lists={archiveLists} />} />
          <Route path="/filters" element={<Filter settings={settings} />} />
          <Route path="/list/:listId/card/:cardId" element={<EditCard />} />
        </Routes>
      )}
    </>
  );
};

export default App;
