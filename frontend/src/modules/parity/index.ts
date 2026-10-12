import './parity.css';
import { registerAbout } from './about';
import { bindPrefetch } from './bits';
import { registerCompare } from './compare';
import { registerOverview } from './overview';
import { registerProposals } from './proposals';

registerOverview();
registerCompare();
registerAbout();
registerProposals();
bindPrefetch();
