export const LOBBY_AVATARS = ['debugger', 'architect', 'designer', 'tester', 'builder', 'navigator', 'scribe', 'researcher', 'coder', 'captain'] as const;
export type LobbyAvatar = (typeof LOBBY_AVATARS)[number];

export const LOBBY_REACTIONS = {
  happy: 'Happy',
  sad: 'Sad',
  excited: 'Excited',
  crying: 'Crying',
  ready: 'Ready',
  angry: 'Angry',
} as const;
export type LobbyReaction = keyof typeof LOBBY_REACTIONS;

export function isLobbyReaction(value: unknown): value is LobbyReaction {
  return typeof value === 'string' && Object.hasOwn(LOBBY_REACTIONS, value);
}

export const NICKNAME_LIMIT = 24;
export const DRIVER_START_MINIMUM = 4;
export const REACTION_DURATION = 10_000;
