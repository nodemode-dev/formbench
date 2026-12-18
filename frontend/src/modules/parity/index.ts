import './browse.css';
import { registerAbout } from './about';
import { registerAppPage } from './apppage';
import { registerBoard } from './board';
import { registerCompareMode } from './comparemode';
import { registerProposals } from './proposals';
import { bindPrefetch } from './store';
import { registerUpdates } from './updates';

registerBoard();
registerAppPage();
registerCompareMode();
registerAbout();
registerProposals();
registerUpdates();
bindPrefetch();
