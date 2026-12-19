using System;
using System.Collections.Generic;
using System.Threading.Tasks;
using Newtonsoft.Json.Linq;
using SecretSanta.Net.GraphQL;

namespace SecretSanta.Api
{
    /// <summary>
    /// The game API over AppSync. Documents follow the schema in docs/integration-contracts.md.
    /// </summary>
    public sealed class AppSyncSecretSantaApi : ISecretSantaApi
    {
        // AppSync sends subscribers only the fields the triggering mutation selected.
        // So every mutation that feeds onGroupUpdated asks for the full group.
        const string GroupFields =
            "id name budget currency organiserId status revealAt " +
            "members { userId displayName city avatarKey } " +
            "offLimits { a b }";

        const string WishlistFields = "userId groupId items updatedAt";
        const string GifteeWishlistFields = "userId groupId items lockedCount unlockedBy updatedAt";

        const string MyGroupsQuery =
            "query MyGroups { myGroups { " + GroupFields + " } }";

        const string CreateGroupMutation =
            "mutation CreateGroup($name: String!, $budget: Int!, $currency: String!) { " +
            "createGroup(name: $name, budget: $budget, currency: $currency) { " + GroupFields + " } }";

        const string JoinGroupMutation =
            "mutation JoinGroup($groupId: ID!) { joinGroup(groupId: $groupId) { " + GroupFields + " } }";

        const string MyWishlistQuery =
            "query MyWishlist($groupId: ID!) { myWishlist(groupId: $groupId) { " + WishlistFields + " } }";

        const string SaveWishlistMutation =
            "mutation SaveWishlist($groupId: ID!, $items: [String!]!) { " +
            "saveWishlist(groupId: $groupId, items: $items) { " + WishlistFields + " } }";

        const string MyGifteeWishlistQuery =
            "query MyGifteeWishlist($groupId: ID!) { myGifteeWishlist(groupId: $groupId) { " + GifteeWishlistFields + " } }";

        const string GiftIdeasQuery =
            "query GiftIdeas($groupId: ID!) { giftIdeas(groupId: $groupId) }";

        const string RunDrawMutation =
            "mutation RunDraw($groupId: ID!) { runDraw(groupId: $groupId) { " + GroupFields + " } }";

        const string DropOutMutation =
            "mutation DropOut($groupId: ID!) { dropOut(groupId: $groupId) { " + GroupFields + " } }";

        const string SetOffLimitsMutation =
            "mutation SetOffLimits($groupId: ID!, $pairs: [PairInput!]!) { " +
            "setOffLimits(groupId: $groupId, pairs: $pairs) { " + GroupFields + " } }";

        const string SetRevealAtMutation =
            "mutation SetRevealAt($groupId: ID!, $revealAt: AWSDateTime!) { " +
            "setRevealAt(groupId: $groupId, revealAt: $revealAt) { " + GroupFields + " } }";

        const string SetAvatarMutation =
            "mutation SetAvatar($groupId: ID!, $avatarKey: String!) { " +
            "setAvatar(groupId: $groupId, avatarKey: $avatarKey) { " + GroupFields + " } }";

        const string MyAssignmentQuery =
            "query MyAssignment($groupId: ID!) { myAssignment(groupId: $groupId) { groupId giverId receiverId receiverName } }";

        const string MyPartyTicketQuery =
            "query MyPartyTicket($groupId: ID!) { myPartyTicket(groupId: $groupId) { groupId userId gameSessionId endpoint playerSessionId } }";

        const string MyVoiceLineQuery =
            "query MyVoiceLine($groupId: ID!) { myVoiceLine(groupId: $groupId) { url expiresAt } }";

        const string LeaderboardQuery =
            "query Leaderboard($groupId: ID!) { leaderboard(groupId: $groupId) { userId displayName score badges } }";

        const string OnGroupUpdatedSubscription =
            "subscription OnGroupUpdated($groupId: ID!) { onGroupUpdated(groupId: $groupId) { " + GroupFields + " } }";

        readonly GraphQLClient _gql;
        readonly AppSyncRealtimeClient _realtime;

        public AppSyncSecretSantaApi(GraphQLClient gql, AppSyncRealtimeClient realtime)
        {
            _gql = gql;
            _realtime = realtime;
            _realtime.LiveChanged += live => LiveChanged?.Invoke(live);
        }

        public bool IsMock => false;
        public bool IsLive => _realtime.IsLive;
        public event Action<bool> LiveChanged;

        public async Task<List<Group>> MyGroupsAsync() =>
            await _gql.ExecuteAsync<List<Group>>(MyGroupsQuery, null, "myGroups") ?? new List<Group>();

        public Task<Group> CreateGroupAsync(string name, int budget, string currency) =>
            _gql.ExecuteAsync<Group>(CreateGroupMutation, new { name, budget, currency }, "createGroup");

        public Task<Group> JoinGroupAsync(string groupId) =>
            _gql.ExecuteAsync<Group>(JoinGroupMutation, new { groupId }, "joinGroup");

        public Task<Wishlist> MyWishlistAsync(string groupId) =>
            _gql.ExecuteAsync<Wishlist>(MyWishlistQuery, new { groupId }, "myWishlist");

        public Task<Wishlist> MyGifteeWishlistAsync(string groupId) =>
            _gql.ExecuteAsync<Wishlist>(MyGifteeWishlistQuery, new { groupId }, "myGifteeWishlist");

        public Task<Wishlist> SaveWishlistAsync(string groupId, IReadOnlyList<string> items) =>
            _gql.ExecuteAsync<Wishlist>(SaveWishlistMutation, new { groupId, items }, "saveWishlist");

        public async Task<List<string>> GiftIdeasAsync(string groupId) =>
            await _gql.ExecuteAsync<List<string>>(GiftIdeasQuery, new { groupId }, "giftIdeas") ?? new List<string>();

        public Task<Group> RunDrawAsync(string groupId) =>
            _gql.ExecuteAsync<Group>(RunDrawMutation, new { groupId }, "runDraw");

        public Task<Group> DropOutAsync(string groupId) =>
            _gql.ExecuteAsync<Group>(DropOutMutation, new { groupId }, "dropOut");

        public Task<Group> SetOffLimitsAsync(string groupId, IReadOnlyList<Pair> pairs) =>
            _gql.ExecuteAsync<Group>(SetOffLimitsMutation, new { groupId, pairs }, "setOffLimits");

        public Task<Group> SetRevealAtAsync(string groupId, string revealAtIso) =>
            _gql.ExecuteAsync<Group>(SetRevealAtMutation, new { groupId, revealAt = revealAtIso }, "setRevealAt");

        public Task<Group> SetAvatarAsync(string groupId, string avatarKey) =>
            _gql.ExecuteAsync<Group>(SetAvatarMutation, new { groupId, avatarKey }, "setAvatar");

        public Task<Assignment> MyAssignmentAsync(string groupId) =>
            _gql.ExecuteAsync<Assignment>(MyAssignmentQuery, new { groupId }, "myAssignment");

        public Task<PartyTicket> MyPartyTicketAsync(string groupId) =>
            _gql.ExecuteAsync<PartyTicket>(MyPartyTicketQuery, new { groupId }, "myPartyTicket");

        public Task<VoiceLine> MyVoiceLineAsync(string groupId) =>
            _gql.ExecuteAsync<VoiceLine>(MyVoiceLineQuery, new { groupId }, "myVoiceLine");

        public async Task<List<LeaderboardEntry>> LeaderboardAsync(string groupId) =>
            await _gql.ExecuteAsync<List<LeaderboardEntry>>(LeaderboardQuery, new { groupId }, "leaderboard") ?? new List<LeaderboardEntry>();

        public IDisposable SubscribeToGroup(string groupId, Action<Group> onUpdate, Action<string> onError) =>
            _realtime.Subscribe(OnGroupUpdatedSubscription, new { groupId },
                data =>
                {
                    // onGroupUpdated is nullable in the schema; ignore empty events
                    if (data["onGroupUpdated"] is JObject g) onUpdate?.Invoke(g.ToObject<Group>());
                },
                onError);
    }
}
