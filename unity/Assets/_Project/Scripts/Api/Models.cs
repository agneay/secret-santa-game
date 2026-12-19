using System.Collections.Generic;
using Newtonsoft.Json;
using Newtonsoft.Json.Converters;
using UnityEngine.Scripting;

// Types from the GraphQL schema in docs/integration-contracts.md, section 1.
// Field names match the schema exactly. Dates stay strings (AWSDateTime, ISO 8601 UTC)
// so nothing shifts time zones on the way through.
namespace SecretSanta.Api
{
    [JsonConverter(typeof(StringEnumConverter))]
    public enum GroupStatus
    {
        OPEN,
        DRAWN,
        REVEALED
    }

    [Preserve]
    public sealed class Group
    {
        public string id;
        public string name;
        public int budget;              // whole currency units
        public string currency;         // "INR"
        public string organiserId;
        public List<Member> members = new List<Member>();
        public List<Pair> offLimits = new List<Pair>();
        public GroupStatus status;
        public string revealAt;         // AWSDateTime or null

        [Preserve] public Group() { }

        public bool IsOrganiser(string userId) => organiserId == userId;

        public Member FindMember(string userId) => members?.Find(m => m.userId == userId);
    }

    [Preserve]
    public sealed class Member
    {
        public string userId;
        public string displayName;
        public string city;
        public string avatarKey;

        [Preserve] public Member() { }
    }

    [Preserve]
    public sealed class Pair
    {
        public string a;
        public string b;

        [Preserve] public Pair() { }
    }

    [Preserve]
    public sealed class Wishlist
    {
        public string userId;
        public string groupId;
        public List<string> items = new List<string>();
        public int lockedCount;
        public string unlockedBy;
        public string updatedAt;

        [Preserve] public Wishlist() { }
    }

    [Preserve]
    public sealed class Assignment
    {
        public string groupId;
        public string giverId;
        public string receiverId;
        public string receiverName;

        [Preserve] public Assignment() { }
    }

    [Preserve]
    public sealed class PartyTicket
    {
        public string groupId;
        public string userId;
        public string gameSessionId;
        public string endpoint;
        public string playerSessionId;

        [Preserve] public PartyTicket() { }
    }

    [Preserve]
    public sealed class VoiceLine
    {
        public string url;
        public string expiresAt;

        [Preserve] public VoiceLine() { }
    }

    [Preserve]
    public sealed class LeaderboardEntry
    {
        public string userId;
        public string displayName;
        public int score;
        public List<string> badges = new List<string>();

        [Preserve] public LeaderboardEntry() { }
    }
}
