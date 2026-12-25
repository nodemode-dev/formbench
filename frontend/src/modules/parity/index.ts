import './browse.css';
import { registerAbout } from './about';
import { registerBoard } from './board';
import { registerCompare } from './compare';
import { registerDashboard } from './dashboard';
import { registerProductPage } from './product';
import { registerProposals } from './proposals';
import { bindPrefetch } from './store';
import { registerUpdates } from './updates';

registerBoard();
registerDashboard();
registerProductPage();
registerCompare();
registerAbout();
registerProposals();
registerUpdates();
bindPrefetch();
