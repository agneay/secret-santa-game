export type PartyStatus = 'LOBBY' | 'STARTING' | 'RUNNING' | 'FINALIZING' | 'COMPLETED' | 'CANCELLED';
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
  round?: number;
  startsAt?: string;
  endsAt?: string;
  startsAtEpochMs?: number;
  endsAtEpochMs?: number;
  lastBroadcastAtMs?: number;
  timerExecutionArn?: string;
  winnerId?: string | null;
  finalizedAt?: string;
  resultsBroadcastAt?: string;
  resultsBroadcastSummary?: {
    total: number;
    sent: number;
    gone: number;
    failed: number;
  };
  finalizeAttempts?: number;
  finalizeError?: string;
  finalizeFailedAt?: string;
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
  score?: number;
  lastSeq?: number;
  lastTapAtMs?: number;
  tapTokens?: number;
  badges?: string[];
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

export interface LeaderboardEntry {
  userId: string;
  score: number;
  badges: string[];
}

export interface LeaderboardEntryItem extends LeaderboardEntry {
  groupId: string;
  partyId?: string;
  roundsPlayed?: number;
  lastRoundScore?: number;
  lastRoundKey?: string;
  appliedRoundKeys?: string[];
  updatedAt: string;
}

export interface AuthorizedPartyContext {
  partyId: string;
  groupId: string;
  userId: string;
  expiresAt: number;
}
