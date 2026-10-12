import './social.css';
import { provide } from '../../app/registry';
import { bell, follow, rating, stance, upvote } from './widgets';
import './views';

provide('upvote', upvote);
provide('stance', stance);
provide('rating', rating);
provide('follow', follow);
provide('bell', bell);
