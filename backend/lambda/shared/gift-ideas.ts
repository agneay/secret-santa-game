import { GameError, type AssignmentItem, type GroupItem } from './data';

export const MAX_IDEAS = 5;

/**
 * Who the caller is buying for, if gift ideas are allowed yet. Ideas are for the giftee's
 * wishlist, so they unlock only at the kickoff (REVEALED), when the game shows the match.
 */
export function gifteeFor(group: GroupItem, assignment: AssignmentItem | undefined): string {
  if (group.status !== 'REVEALED') {
    throw new GameError(
      "Gift ideas unlock at the kickoff, when you find out who you're buying for.",
      'NotRevealed',
    );
  }
  if (!assignment) {
    throw new GameError("You don't have anyone to buy for in this group.", 'NoAssignment');
  }
  return assignment.receiverId;
}

export function mockIdeas(wishlist: string[], budget: number, currency: string): string[] {
  return wishlist
    .slice(0, MAX_IDEAS)
    .map((item) => `[mock] Something like "${item}", around ${currency} ${Math.round(budget * 0.8)}`);
}
