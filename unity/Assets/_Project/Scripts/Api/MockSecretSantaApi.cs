using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using Newtonsoft.Json;
using SecretSanta.Auth;
using SecretSanta.Net;
using SecretSanta.Net.GraphQL;

namespace SecretSanta.Api
{
    /// <summary>
    /// In-memory stand-in for AppSync. Same rules as the contract where they matter
    /// (owner-only wishlists, members-only subscriptions). Data lasts until you stop Play mode.
    ///
    /// To show live updates on a single machine, three mock players join every group
    /// you create, a couple of seconds apart. There's also a ready-made group "g-demo" to join.
    /// </summary>
    public sealed class MockSecretSantaApi : ISecretSantaApi
    {
        public const string DemoGroupId = "g-demo";
        const float Latency = 0.25f;

        static readonly Member[] MockPlayers =
        {
            new Member { userId = "mock-holly", displayName = "Holly (mock)", city = "Kochi", avatarKey = "avatar/elf" },
            new Member { userId = "mock-jasper", displayName = "Jasper (mock)", city = "Pune", avatarKey = "avatar/reindeer" },
            new Member { userId = "mock-noel", displayName = "Noel (mock)", city = "Chennai", avatarKey = "avatar/snowman" }
        };

        // The "server": shared by every instance for the whole Play session
        static readonly Dictionary<string, Group> Groups = new Dictionary<string, Group>();
        static readonly Dictionary<string, Wishlist> Wishlists = new Dictionary<string, Wishlist>(); // key: groupId|userId
        static readonly Dictionary<string, Assignment> Assignments = new Dictionary<string, Assignment>(); // key: groupId|giverId
        static readonly List<(string groupId, string userId, Action<Group> onUpdate)> Subscribers =
            new List<(string, string, Action<Group>)>();
        static int _nextId = 1;

        [UnityEngine.RuntimeInitializeOnLoadMethod(UnityEngine.RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            Groups.Clear();
            Wishlists.Clear();
            Assignments.Clear();
            Subscribers.Clear();
            _nextId = 1;
        }

        public bool IsMock => true;
        public bool IsLive => true;
        public event Action<bool> LiveChanged { add { } remove { } }

        static string Me
        {
            get
            {
                if (!AuthSession.IsSignedIn) throw new ApiException("You're not signed in.", "Unauthorized", true);
                return AuthSession.UserId;
            }
        }

        static string MyName
        {
            get
            {
                if (!string.IsNullOrWhiteSpace(AuthSession.DisplayName)) return AuthSession.DisplayName;
                var email = AuthSession.Email ?? "player";
                var at = email.IndexOf('@');
                return at > 0 ? email.Substring(0, at) : email;
            }
        }

        public async Task<List<Group>> MyGroupsAsync()
        {
            await MainThread.Delay(Latency);
            var me = Me;
            return Groups.Values.Where(g => g.FindMember(me) != null).Select(x => Copy(x)).ToList();
        }

        public async Task<Group> CreateGroupAsync(string name, int budget, string currency)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            if (string.IsNullOrWhiteSpace(name)) throw new ApiException("Give the group a name.");
            if (budget <= 0) throw new ApiException("The budget must be more than zero.");

            var group = new Group
            {
                id = "g-" + (_nextId++).ToString("000"),
                name = name.Trim(),
                budget = budget,
                currency = currency,
                organiserId = me,
                status = GroupStatus.OPEN,
                members = { new Member { userId = me, displayName = MyName } }
            };
            Groups[group.id] = group;

            AddMockPlayersOverTime(group.id);
            return Copy(group);
        }

        public async Task<Group> JoinGroupAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            EnsureDemoGroup();
            if (!Groups.TryGetValue(groupId ?? "", out var group))
                throw new ApiException($"There's no group with the ID '{groupId}'.", "NotFound");
            if (group.status != GroupStatus.OPEN)
                throw new ApiException("This group has already drawn names. Ask the organiser.", "GroupClosed");

            if (group.FindMember(me) == null)
            {
                group.members.Add(new Member { userId = me, displayName = MyName });
                Publish(group);
            }
            return Copy(group);
        }

        public async Task<Wishlist> MyWishlistAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            RequireMember(groupId, me);
            return Wishlists.TryGetValue(Key(groupId, me), out var w) ? Copy(w) : null;
        }

        /// <summary>Like the real API (#46, #49): only after the kickoff, and only your giftee's unlocked wishes.</summary>
        public async Task<Wishlist> MyGifteeWishlistAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var giftee = GifteeFor(groupId);
            var full = Wishlists.TryGetValue(Key(groupId, giftee), out var w) ? Copy(w) : MockGifteeWishlist(groupId, giftee);
            if (full == null) return null;
            var all = full.items ?? new List<string>();
            full.unlockedBy = "KICKOFF";
            if (all.Count > 1)
            {
                full.lockedCount = all.Count - 1;
                full.items = new List<string> { all[0] };
            }
            else
            {
                full.lockedCount = 0;
            }
            return full;
        }

        string GifteeFor(string groupId)
        {
            var me = Me;
            var group = RequireMember(groupId, me);
            if (group.status != GroupStatus.REVEALED)
                throw new ApiException("Gift ideas unlock at the kickoff, when you find out who you're buying for.", "NotRevealed");
            if (!Assignments.TryGetValue(Key(groupId, me), out var a))
                throw new ApiException("You don't have anyone to buy for in this group.", "NoAssignment");
            return a.receiverId;
        }

        // mock players never write wishlists, so give them a believable one
        static Wishlist MockGifteeWishlist(string groupId, string userId) => userId != null && userId.StartsWith("mock-")
            ? new Wishlist { groupId = groupId, userId = userId, items = new List<string> { "a cosy scarf", "dark chocolate", "a mystery novel" } }
            : null;

        public async Task<Wishlist> SaveWishlistAsync(string groupId, IReadOnlyList<string> items)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            RequireMember(groupId, me);
            var w = new Wishlist
            {
                userId = me,
                groupId = groupId,
                items = items.ToList(),
                updatedAt = DateTime.UtcNow.ToString("yyyy-MM-ddTHH:mm:ssZ")
            };
            Wishlists[Key(groupId, me)] = w;
            return Copy(w);
        }

        public async Task<List<string>> GiftIdeasAsync(string groupId)
        {
            await MainThread.Delay(Latency * 4); // pretend Bedrock is thinking
            var me = Me;
            var group = RequireMember(groupId, me);
            var giftee = GifteeFor(groupId); // ideas are for the person you're buying for (#46)
            var items = Wishlists.TryGetValue(Key(groupId, giftee), out var w) ? w.items
                : MockGifteeWishlist(groupId, giftee)?.items ?? new List<string>();
            var price = $"{group.budget} {group.currency}";

            if (items.Count == 0)
                return new List<string>
                {
                    $"A festive mug and good coffee (under {price})",
                    $"A paperback from a local bookshop (under {price})",
                    $"A small potted plant (under {price})"
                };

            return items.Take(5).Select(i => $"Something around \"{i}\", within {price} (mock idea)").ToList();
        }

        public async Task<Group> RunDrawAsync(string groupId)
        {
            await MainThread.Delay(Latency * 2);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (!group.IsOrganiser(me)) throw new ApiException("Only the organiser can run the draw.", "Unauthorized");
            if (group.status != GroupStatus.OPEN) throw new ApiException("The draw has already been run.", "InvalidState");
            if (group.members.Count < 2) throw new ApiException("Need at least 2 members to run the draw.", "InvalidState");
            Draw(group);
            return Copy(group);
        }

        // the draw itself, shared with the mock reveal (Step Functions runs it there, not the organiser)
        void Draw(Group group)
        {
            var groupId = group.id;

            // Simple cyclic derangement for mock mode
            var shuffled = group.members.OrderBy(_ => UnityEngine.Random.value).ToList();
            for (var i = 0; i < shuffled.Count; i++)
            {
                var giver = shuffled[i];
                var receiver = shuffled[(i + 1) % shuffled.Count];
                Assignments[Key(groupId, giver.userId)] = new Assignment
                {
                    groupId = groupId,
                    giverId = giver.userId,
                    receiverId = receiver.userId,
                    receiverName = receiver.displayName
                };
            }

            group.status = GroupStatus.DRAWN;
            Publish(group);
        }

        public async Task<Group> DropOutAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (group.status == GroupStatus.REVEALED)
                throw new ApiException("Cannot drop out after reveal night has started.", "InvalidState");

            if (group.status == GroupStatus.DRAWN)
            {
                var myAssign = Assignments.TryGetValue(Key(groupId, me), out var a) ? a : null;
                var giverAssign = Assignments.Values.FirstOrDefault(x => x.groupId == groupId && x.receiverId == me);
                if (giverAssign != null && myAssign != null)
                {
                    giverAssign.receiverId = myAssign.receiverId;
                    giverAssign.receiverName = myAssign.receiverName;
                }
                Assignments.Remove(Key(groupId, me));
            }

            group.members.RemoveAll(m => m.userId == me);
            Publish(group);
            return Copy(group);
        }

        public async Task<Group> SetOffLimitsAsync(string groupId, IReadOnlyList<Pair> pairs)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (!group.IsOrganiser(me)) throw new ApiException("Only the organiser can set off-limits pairs.", "Unauthorized");
            if (group.status != GroupStatus.OPEN) throw new ApiException("Off-limits can only be changed while OPEN.", "InvalidState");
            group.offLimits = pairs?.Select(p => new Pair { a = p.a, b = p.b }).ToList() ?? new List<Pair>();
            Publish(group);
            return Copy(group);
        }

        public async Task<Group> SetRevealAtAsync(string groupId, string revealAtIso)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (!group.IsOrganiser(me)) throw new ApiException("Only the organiser can schedule reveal night.", "Unauthorized");
            if (group.status == GroupStatus.REVEALED) throw new ApiException("Reveal has already started.", "InvalidState");
            group.revealAt = revealAtIso;
            Publish(group);
            return Copy(group);
        }

        public async Task<Group> SetAvatarAsync(string groupId, string avatarKey)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (!Ui.AvatarCatalog.IsValidKey(avatarKey))
                throw new ApiException($"Unknown avatar '{avatarKey}'.", "InvalidAvatar");
            var member = group.FindMember(me);
            if (member != null) member.avatarKey = avatarKey;
            Publish(group);
            return Copy(group);
        }

        public async Task<Assignment> MyAssignmentAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            RequireMember(groupId, me);
            return Assignments.TryGetValue(Key(groupId, me), out var a) ? Copy(a) : null;
        }

        public async Task<PartyTicket> MyPartyTicketAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (group.status != GroupStatus.REVEALED) return null;
            return new PartyTicket
            {
                groupId = groupId,
                userId = me,
                gameSessionId = "pty-mock-" + groupId,
                endpoint = "mock://party",
                playerSessionId = "mock-token-" + me
            };
        }

        public async Task<VoiceLine> MyVoiceLineAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (group.status != GroupStatus.REVEALED) return null;
            return new VoiceLine
            {
                url = "",
                expiresAt = DateTime.UtcNow.AddHours(1).ToString("yyyy-MM-ddTHH:mm:ssZ")
            };
        }

        public async Task<List<LeaderboardEntry>> LeaderboardAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            return group.members.Select((m, idx) => new LeaderboardEntry
            {
                userId = m.userId,
                displayName = m.displayName,
                score = idx == 0 ? 120 : 80,
                badges = idx == 0 ? new List<string> { "fast-unwrapper", "participant" } : new List<string> { "participant" }
            }).ToList();
        }

        /// <summary>Simulates Step Functions opening reveal night in mock mode.</summary>
        public async Task<Group> TriggerMockRevealAsync(string groupId)
        {
            await MainThread.Delay(Latency);
            var me = Me;
            var group = RequireMember(groupId, me);
            if (group.status == GroupStatus.OPEN) Draw(group);
            group.status = GroupStatus.REVEALED;
            Publish(group);
            return Copy(group);
        }

        public IDisposable SubscribeToGroup(string groupId, Action<Group> onUpdate, Action<string> onError)
        {
            string me;
            try
            {
                me = Me;
                RequireMember(groupId, me);   // AppSync checks membership too
            }
            catch (ApiException e)
            {
                onError?.Invoke(e.Message);
                return new Unsubscriber(null);
            }

            var entry = (groupId, me, onUpdate);
            Subscribers.Add(entry);
            return new Unsubscriber(() => Subscribers.Remove(entry));
        }

        // ---------- helpers ----------

        static async void AddMockPlayersOverTime(string groupId)
        {
            foreach (var player in MockPlayers)
            {
                await MainThread.Delay(2f);
                if (!Groups.TryGetValue(groupId, out var group) || group.status != GroupStatus.OPEN) return;
                if (group.FindMember(player.userId) != null) continue;
                group.members.Add(Copy(player));
                Publish(group);
            }
        }

        static void EnsureDemoGroup()
        {
            if (Groups.ContainsKey(DemoGroupId)) return;
            var demo = new Group
            {
                id = DemoGroupId,
                name = "Demo: Office Secret Santa",
                budget = 1000,
                currency = "INR",
                organiserId = MockPlayers[0].userId,
                status = GroupStatus.OPEN,
                members = MockPlayers.Select(x => Copy(x)).ToList()
            };
            Groups[demo.id] = demo;
        }

        static Group RequireMember(string groupId, string me)
        {
            EnsureDemoGroup();
            if (!Groups.TryGetValue(groupId ?? "", out var group))
                throw new ApiException($"There's no group with the ID '{groupId}'.", "NotFound");
            if (group.FindMember(me) == null)
                throw new ApiException("You're not a member of this group.", "Unauthorized");
            return group;
        }

        static void Publish(Group group)
        {
            foreach (var (groupId, userId, onUpdate) in Subscribers.ToList())
            {
                if (groupId != group.id || group.FindMember(userId) == null) continue;
                var copy = Copy(group);
                MainThread.Post(() => onUpdate?.Invoke(copy));
            }
        }

        static string Key(string groupId, string userId) => groupId + "|" + userId;

        static T Copy<T>(T value) => JsonConvert.DeserializeObject<T>(JsonConvert.SerializeObject(value));

        sealed class Unsubscriber : IDisposable
        {
            Action _dispose;
            public Unsubscriber(Action dispose) => _dispose = dispose;
            public void Dispose()
            {
                _dispose?.Invoke();
                _dispose = null;
            }
        }
    }
}
