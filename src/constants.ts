export const VERSION = 'v0.10.0';
export const REPO_PATH = 'https://github.com/Littux-Dustux/new-reddit-com';
export const REPO_API_PATH = 'https://api.github.com/repos/Littux-Dustux/new-reddit-com';
export const AGE_VERIFY_URL = 'https://www.reddit.com/age/provide';

export const GQL_URL = 'https://cf.gql-fed.reddit.com';
export const REST_URL = 'https://oauth.reddit.com';
export const SHREDDIT_GQL_URL = 'https://www.reddit.com/svc/shreddit/graphql';
export const GQL_REALTIME_URL = 'wss://gql-realtime.reddit.com/query';

export const REDDIT_DOMAINS = new Set(['reddit.com', 'www.reddit.com', 'old.reddit.com', 'new.reddit.com', 'np.reddit.com', 'redd.it', window.location.host]);

export const COMMENT_REGEX = /\/(?:r|user)\/\w+\/comments\/\w+\/([^/]*?)\/\w+\/?$/;
export const POST_REGEX = /\/(?:r|user)\/\w+\/comments\/\w+\/([^/]*?)\/?$/;
export const SUBREDDIT_REGEX = /^\/r\/\w+\/?$/;

export const SPEZ_LASER_EYES_ICON = 'https://i.redd.it/2b0n9lmpcvvh1.png';
export const MAX_COMMENTS_DEPTH = 16;

// localStorage keys
export const SUBSCRIBED_SUB_NAMES_KEY = 'subscribedNames';
export const HOME_LAST_CURSOR_KEY = 'lastHomeFeedCursor';
export const HOME_CURSOR_TTL = 3 * 3600e3; // 3 HOURS