using System;
using System.Collections.Generic;
using System.Threading.Tasks;

namespace SecretSanta.Api
{
    /// <summary>
    /// The game API the screens use. AppSyncSecretSantaApi talks to Agneay's AppSync;
    /// MockSecretSantaApi runs everything in memory. Failures throw ApiException.
    /// </summary>
    public interface ISecretSantaApi
    {
        bool IsMock { get; }

        /// <summary>True while live updates are connected.</summary>
        bool IsLive { get; }
        event Action<bool> LiveChanged;

        Task<List<Group>> MyGroupsAsync();
        Task<Group> CreateGroupAsync(string name, int budget, string currency);
        Task<Group> JoinGroupAsync(string groupId);

        Task<Wishlist> MyWishlistAsync(string groupId);
        /// <summary>The wishlist of the person you're buying for. Only after the kickoff (REVEALED); null if none.</summary>
        Task<Wishlist> MyGifteeWishlistAsync(string groupId);
        Task<Wishlist> SaveWishlistAsync(string groupId, IReadOnlyList<string> items);
        Task<List<string>> GiftIdeasAsync(string groupId);

        Task<Group> RunDrawAsync(string groupId);
        Task<Group> DropOutAsync(string groupId);
        Task<Group> SetOffLimitsAsync(string groupId, IReadOnlyList<Pair> pairs);
        Task<Group> SetRevealAtAsync(string groupId, string revealAtIso);
        Task<Group> SetAvatarAsync(string groupId, string avatarKey);

        Task<Assignment> MyAssignmentAsync(string groupId);
        Task<PartyTicket> MyPartyTicketAsync(string groupId);
        Task<VoiceLine> MyVoiceLineAsync(string groupId);
        Task<List<LeaderboardEntry>> LeaderboardAsync(string groupId);

        /// <summary>
        /// onGroupUpdated(groupId). onUpdate runs on the main thread with the new group.
        /// Dispose the result to stop listening.
        /// </summary>
        IDisposable SubscribeToGroup(string groupId, Action<Group> onUpdate, Action<string> onError);
    }
}
