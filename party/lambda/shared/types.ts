export type PartyStatus = 'LOBBY' | 'COUNTDOWN' | 'RUNNING' | 'RESULTS';
export type ConnectionStatus = 'PENDING' | 'CONNECTED' | 'DISCONNECTED';

export interface GroupPartyItem {
  PK: `GROUP#${string}`;
  SK: 'PARTY';
  groupId: string;
  partyId: string;
  createdAt: string;
  updatedAt: string;
  expiresAt: number;
}

export interface PartyMetaItem {
  PK: `PARTY#${string}`;
  SK: 'META';
  partyId: string;
  groupId: string;
  status: PartyStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: number;
}

export interface PlayerItem {
  PK: `PARTY#${string}`;
  SK: `PLAYER#${string}`;
  partyId: string;
  groupId: string;
  userId: string;
  tokenHash: string;
  connectionId?: string;
  connectionStatus: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: number;
}

export interface ConnectionItem {
  PK: `CONN#${string}`;
  SK: 'META';
  connectionId: string;
  partyId: string;
  groupId: string;
  userId: string;
  connectionStatus: ConnectionStatus;
  createdAt: string;
  updatedAt: string;
  expiresAt: number;
}

export interface LeaderboardEntryItem {
  groupId: string;
  userId: string;
  score: number;
  badges: string[];
  updatedAt: string;
}

export interface AuthorizedPartyContext {
  partyId: string;
  groupId: string;
  userId: string;
  expiresAt: number;
}
