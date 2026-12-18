using System;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using SecretSanta.Analytics;
using SecretSanta.Api;
using SecretSanta.Auth;
using SecretSanta.Features.Reveal;
using SecretSanta.Net.GraphQL;
using UnityEngine;
using UnityEngine.SceneManagement;
using UnityEngine.UI;

namespace SecretSanta.Features.Lobby
{
    /// <summary>
    /// Lobby: your groups, create or join a group, the selected group's members (live through
    /// onGroupUpdated), your wishlist for that group and gift ideas.
    /// The scene comes from the menu Secret Santa > Rebuild Lobby Scene, which fills in these references.
    /// </summary>
    public sealed class LobbyScreen : MonoBehaviour
    {
        public const string SceneName = "Lobby";
        public const int MaxWishlistItems = 20;

        [Header("Top bar")]
        public Text userText;
        public Text modeText;
        public Text liveText;
        public Button signOutButton;

        [Header("Groups")]
        public RectTransform groupListContent;
        public Button groupButtonTemplate;
        public Text noGroupsText;
        public Button refreshButton;
        public InputField createNameInput;
        public InputField createBudgetInput;
        public InputField createCurrencyInput;
        public Button createButton;
        public InputField joinIdInput;
        public Button joinButton;

        [Header("Selected group")]
        public GameObject detailPanel;
        public GameObject emptyPanel;
        public Text groupNameText;
        public InputField groupIdField;
        public Button copyIdButton;
        public Text groupInfoText;
        public Text membersText;

        [Header("Wishlist")]
        public InputField wishlistInput;
        public Button saveWishlistButton;
        public Button giftIdeasButton;
        public Text giftIdeasText;

        [Header("Draw & Reveal")]
        public Text drawStatusText;
        public Button runDrawButton;
        public Button openRevealButton;
        public Button dropOutButton;

        [Header("Status")]
        public Text statusText;

        static readonly Color ErrorColor = new Color(1f, 0.55f, 0.55f);
        static readonly Color InfoColor = new Color(0.9f, 0.95f, 0.9f);
        static readonly Color LiveColor = new Color(0.55f, 1f, 0.6f);
        static readonly Color OfflineColor = new Color(1f, 0.8f, 0.5f);

        ISecretSantaApi _api;
        readonly List<Group> _groups = new List<Group>();
        readonly List<Button> _groupButtons = new List<Button>();
        Group _selected;
        IDisposable _subscription;
        List<string> _savedItems = new List<string>();
        int _busy;

        void Awake()
        {
            if (!AuthSession.IsSignedIn)
            {
                SceneManager.LoadScene(0); // the sign-in scene is first in Build Settings
                return;
            }

            _api = Services.Api;
            _api.LiveChanged += OnLiveChanged;
            AuthSession.Changed += OnAuthChanged;

            userText.text = $"{AuthSession.Email}";
            modeText.text = _api.IsMock ? "Mock backend (fill in AwsConfigLocal to use AppSync)" : "AppSync";
            groupButtonTemplate.gameObject.SetActive(false);
            if (string.IsNullOrEmpty(createCurrencyInput.text)) createCurrencyInput.text = "INR";

            signOutButton.onClick.AddListener(OnSignOut);
            refreshButton.onClick.AddListener(() => _ = LoadGroups());
            createButton.onClick.AddListener(OnCreate);
            joinButton.onClick.AddListener(OnJoin);
            copyIdButton.onClick.AddListener(OnCopyId);
            saveWishlistButton.onClick.AddListener(OnSaveWishlist);
            giftIdeasButton.onClick.AddListener(OnGiftIdeas);
            if (runDrawButton != null) runDrawButton.onClick.AddListener(OnRunDraw);
            if (openRevealButton != null) openRevealButton.onClick.AddListener(OnOpenReveal);
            if (dropOutButton != null) dropOutButton.onClick.AddListener(OnDropOut);

            OnLiveChanged(_api.IsLive);
            ShowGroup(null);
            SetStatus("", false);
            _ = LoadGroups();
        }

        void OnDestroy()
        {
            _subscription?.Dispose();
            _subscription = null;
            if (_api != null) _api.LiveChanged -= OnLiveChanged;
            AuthSession.Changed -= OnAuthChanged;
        }

        // ---------- groups ----------

        async Task LoadGroups()
        {
            await Run("Loading your groups…", async () =>
            {
                var groups = await _api.MyGroupsAsync();
                _groups.Clear();
                _groups.AddRange(groups);
                RebuildGroupList();

                var keep = _selected != null ? _groups.Find(g => g.id == _selected.id) : null;
                Select(keep ?? _groups.FirstOrDefault());
                SetStatus(_groups.Count == 0 ? "" : $"{_groups.Count} group(s).", false);
            });
        }

        async void OnCreate()
        {
            var name = createNameInput.text.Trim();
            var currency = createCurrencyInput.text.Trim().ToUpperInvariant();
            if (name.Length == 0) { SetStatus("Give the group a name.", true); return; }
            if (!int.TryParse(createBudgetInput.text.Trim(), out var budget) || budget <= 0)
            {
                SetStatus("Enter a budget as a whole number, e.g. 1000.", true);
                return;
            }
            if (currency.Length != 3 || !currency.All(char.IsLetter))
            {
                SetStatus("Use a 3-letter currency code, e.g. INR.", true);
                return;
            }

            await Run("Creating the group…", async () =>
            {
                var group = await _api.CreateGroupAsync(name, budget, currency);
                Upsert(group);
                Select(group);
                createNameInput.text = "";
                SetStatus($"Created \"{group.name}\". Share the group ID so friends can join.", false);
            });
        }

        async void OnJoin()
        {
            var id = joinIdInput.text.Trim();
            if (id.Length == 0) { SetStatus("Paste the group ID a friend shared with you.", true); return; }

            await Run("Joining…", async () =>
            {
                var group = await _api.JoinGroupAsync(id);
                AnalyticsService.Track("group_joined", group.id);
                Upsert(group);
                Select(group);
                joinIdInput.text = "";
                SetStatus($"You joined \"{group.name}\".", false);
            });
        }

        void Upsert(Group group)
        {
            var i = _groups.FindIndex(g => g.id == group.id);
            if (i >= 0) _groups[i] = group;
            else _groups.Add(group);
            RebuildGroupList();
        }

        void RebuildGroupList()
        {
            foreach (var b in _groupButtons) Destroy(b.gameObject);
            _groupButtons.Clear();

            foreach (var group in _groups)
            {
                var button = Instantiate(groupButtonTemplate, groupListContent);
                button.gameObject.SetActive(true);
                button.name = "Group " + group.id;
                var g = group;
                button.onClick.AddListener(() => Select(_groups.Find(x => x.id == g.id)));
                _groupButtons.Add(button);
            }
            RefreshGroupButtonLabels();
            noGroupsText.gameObject.SetActive(_groups.Count == 0);
        }

        void RefreshGroupButtonLabels()
        {
            for (var i = 0; i < _groupButtons.Count && i < _groups.Count; i++)
            {
                var g = _groups[i];
                var selected = _selected != null && _selected.id == g.id;
                var label = _groupButtons[i].GetComponentInChildren<Text>();
                // The built-in font has no emoji, so plain text only
                var count = g.members?.Count ?? 0;
                label.text = $"{(selected ? "> " : "")}{g.name}  ·  {count} {(count == 1 ? "member" : "members")}  ·  {g.status}";
                label.fontStyle = selected ? FontStyle.Bold : FontStyle.Normal;
            }
        }

        // ---------- selected group ----------

        void Select(Group group)
        {
            var changed = _selected?.id != group?.id;
            _selected = group;
            ShowGroup(group);
            RefreshGroupButtonLabels();
            if (!changed) return;

            _subscription?.Dispose();
            _subscription = null;
            _savedItems = new List<string>();
            wishlistInput.text = "";
            giftIdeasText.text = "";

            if (group == null) return;
            _subscription = _api.SubscribeToGroup(group.id, OnGroupUpdated,
                error => SetStatus("Live updates: " + error, true));
            _ = LoadWishlist(group.id);
        }

        void OnGroupUpdated(Group updated)
        {
            if (updated == null) return;
            var before = _groups.Find(g => g.id == updated.id);
            Upsert(updated);

            if (_selected == null || _selected.id != updated.id) return;
            _selected = updated;
            ShowGroup(updated);
            RefreshGroupButtonLabels();

            var news = Describe(before, updated);
            if (news != null) SetStatus(news, false);
        }

        static string Describe(Group before, Group after)
        {
            if (before == null) return null;
            var oldIds = new HashSet<string>(before.members.Select(m => m.userId));
            var newIds = new HashSet<string>(after.members.Select(m => m.userId));
            var joined = after.members.Where(m => !oldIds.Contains(m.userId)).Select(m => m.displayName).ToList();
            var left = before.members.Where(m => !newIds.Contains(m.userId)).Select(m => m.displayName).ToList();

            var parts = new List<string>();
            if (joined.Count > 0) parts.Add(string.Join(", ", joined) + " joined");
            if (left.Count > 0) parts.Add(string.Join(", ", left) + " left");
            if (before.status != after.status) parts.Add("status is now " + after.status);
            return parts.Count > 0 ? string.Join(" · ", parts) + "." : null;
        }

        void ShowGroup(Group group)
        {
            detailPanel.SetActive(group != null);
            emptyPanel.SetActive(group == null);
            if (group == null) return;

            var me = AuthSession.UserId;
            groupNameText.text = group.name;
            groupIdField.text = group.id;

            var organiser = group.FindMember(group.organiserId)?.displayName ?? "someone";
            var role = group.IsOrganiser(me) ? "You're the organiser" : $"Organiser: {organiser}";
            var reveal = string.IsNullOrEmpty(group.revealAt) ? "" : $"  ·  Reveal: {FormatDate(group.revealAt)}";
            groupInfoText.text = $"Budget {group.budget} {group.currency}  ·  {group.status}  ·  {role}{reveal}";

            var lines = group.members.Select(m =>
            {
                var tags = new List<string>();
                if (m.userId == me) tags.Add("you");
                if (m.userId == group.organiserId) tags.Add("organiser");
                var city = string.IsNullOrEmpty(m.city) ? "" : $" ({m.city})";
                var tag = tags.Count > 0 ? $"  [{string.Join(", ", tags)}]" : "";
                return $"• {m.displayName}{city}{tag}";
            });
            membersText.text = $"Members ({group.members.Count})\n" + string.Join("\n", lines);

            var canEditWishlist = group.status != GroupStatus.REVEALED;
            wishlistInput.interactable = canEditWishlist;
            saveWishlistButton.interactable = canEditWishlist && _busy == 0;

            RefreshDrawControls(group);
        }

        void RefreshDrawControls(Group group)
        {
            var me = AuthSession.UserId;
            var isOrg = group.IsOrganiser(me);
            if (drawStatusText != null)
            {
                drawStatusText.text = group.status switch
                {
                    GroupStatus.OPEN => isOrg
                        ? $"Ready to draw ({group.members.Count} members)."
                        : "Waiting for the organiser to run the draw.",
                    GroupStatus.DRAWN => _api.IsMock
                        ? "Names drawn! Click Open Reveal to test reveal night."
                        : "Names drawn! Waiting for reveal night.",
                    GroupStatus.REVEALED => "Reveal night is live! Unwrap your match & join the party.",
                    _ => ""
                };
            }
            if (runDrawButton != null)
            {
                runDrawButton.gameObject.SetActive(isOrg && group.status == GroupStatus.OPEN);
                runDrawButton.interactable = _busy == 0 && group.members.Count >= 2;
            }
            if (openRevealButton != null)
            {
                var showReveal = group.status == GroupStatus.REVEALED || (_api.IsMock && group.status == GroupStatus.DRAWN);
                openRevealButton.gameObject.SetActive(showReveal);
                openRevealButton.interactable = _busy == 0;
            }
            if (dropOutButton != null)
            {
                dropOutButton.gameObject.SetActive(group.status != GroupStatus.REVEALED);
                dropOutButton.interactable = _busy == 0;
            }
        }

        async void OnRunDraw()
        {
            if (_selected == null) return;
            var groupId = _selected.id;
            await Run("Running the Secret Santa draw…", async () =>
            {
                var updated = await _api.RunDrawAsync(groupId);
                AnalyticsService.Track("draw_run", groupId);
                OnGroupUpdated(updated);
                SetStatus("Names drawn! Each member's assignment is sealed until reveal night.", false);
            });
        }

        async void OnOpenReveal()
        {
            if (_selected == null) return;
            if (_selected.status == GroupStatus.DRAWN && _api is MockSecretSantaApi mock)
            {
                await Run("Starting reveal night (mock)…", async () =>
                {
                    var updated = await mock.TriggerMockRevealAsync(_selected.id);
                    OnGroupUpdated(updated);
                });
            }
            if (_selected == null || _selected.status != GroupStatus.REVEALED) return;
            GameContext.SelectedGroup = _selected;
            if (Application.CanStreamedLevelBeLoaded(RevealScreen.SceneName))
                SceneManager.LoadScene(RevealScreen.SceneName);
            else
                SetStatus("Reveal scene isn't in Build Settings. Run Secret Santa > Rebuild All Scenes.", true);
        }

        async void OnDropOut()
        {
            if (_selected == null) return;
            var groupId = _selected.id;
            await Run("Dropping out of group…", async () =>
            {
                await _api.DropOutAsync(groupId);
                _groups.RemoveAll(g => g.id == groupId);
                RebuildGroupList();
                Select(_groups.FirstOrDefault());
                SetStatus("You left the group.", false);
            });
        }

        // ---------- wishlist ----------

        async Task LoadWishlist(string groupId)
        {
            await Run("Loading your wishlist…", async () =>
            {
                var w = await _api.MyWishlistAsync(groupId);
                if (_selected == null || _selected.id != groupId) return; // switched group meanwhile
                _savedItems = w?.items ?? new List<string>();
                wishlistInput.text = string.Join("\n", _savedItems);
                SetStatus(_savedItems.Count == 0
                    ? "Add a few wishes, one per line, then save."
                    : $"Wishlist loaded ({_savedItems.Count} items).", false);
            });
        }

        List<string> ParseWishlist() =>
            wishlistInput.text
                .Split('\n')
                .Select(s => s.Trim())
                .Where(s => s.Length > 0)
                .Distinct()
                .ToList();

        async void OnSaveWishlist()
        {
            if (_selected == null) return;
            var items = ParseWishlist();
            if (items.Count > MaxWishlistItems)
            {
                SetStatus($"Keep it to {MaxWishlistItems} items or fewer.", true);
                return;
            }

            await Run("Saving your wishlist…", async () =>
            {
                await SaveWishlist(items);
                SetStatus($"Saved {items.Count} item(s). Only you can see your wishlist.", false);
            });
        }

        async Task SaveWishlist(List<string> items)
        {
            var w = await _api.SaveWishlistAsync(_selected.id, items);
            _savedItems = w?.items ?? items;
            wishlistInput.text = string.Join("\n", _savedItems);
            AnalyticsService.Track("wishlist_saved", _selected.id, new Dictionary<string, object> { { "items", _savedItems.Count } });
        }

        async void OnGiftIdeas()
        {
            if (_selected == null) return;
            var groupId = _selected.id;
            var items = ParseWishlist();

            await Run("Asking for gift ideas…", async () =>
            {
                // The resolver reads the saved wishlist, so save unsaved edits first
                if (!items.SequenceEqual(_savedItems)) await SaveWishlist(items);

                var ideas = await _api.GiftIdeasAsync(groupId);
                if (_selected == null || _selected.id != groupId) return;
                giftIdeasText.text = ideas.Count == 0
                    ? "No ideas this time. Add a few more wishes and try again."
                    : "Gift ideas\n" + string.Join("\n", ideas.Select(i => "• " + i));
                SetStatus("", false);
            });
        }

        // ---------- misc ----------

        void OnCopyId()
        {
            if (_selected == null) return;
            GUIUtility.systemCopyBuffer = _selected.id;
            SetStatus($"Copied {_selected.id}. Send it to your friends.", false);
        }

        void OnSignOut()
        {
            _subscription?.Dispose();
            _subscription = null;
            Services.Auth.SignOut();
        }

        void OnAuthChanged()
        {
            if (!AuthSession.IsSignedIn && this != null) SceneManager.LoadScene(0);
        }

        void OnLiveChanged(bool live)
        {
            liveText.text = live ? "● Live" : "○ Reconnecting…";
            liveText.color = live ? LiveColor : OfflineColor;
        }

        async Task Run(string working, Func<Task> operation)
        {
            SetBusy(+1);
            SetStatus(working, false);
            try
            {
                await operation();
            }
            catch (ApiException e)
            {
                SetStatus(e.Message, true);
                if (e.IsAuthError) Services.Auth.SignOut();
            }
            catch (Exception e)
            {
                Debug.LogException(e);
                SetStatus("Something went wrong: " + e.Message, true);
            }
            finally
            {
                SetBusy(-1);
            }
        }

        void SetBusy(int delta)
        {
            if (this == null) return; // scene unloaded while a call was in flight
            _busy = Mathf.Max(0, _busy + delta);
            var idle = _busy == 0;
            foreach (var b in new[] { refreshButton, createButton, joinButton, giftIdeasButton })
                b.interactable = idle;
            saveWishlistButton.interactable = idle && _selected != null && _selected.status != GroupStatus.REVEALED;
            if (_selected != null) RefreshDrawControls(_selected);
            foreach (var b in _groupButtons) b.interactable = idle;
        }

        void SetStatus(string message, bool isError)
        {
            if (this == null || statusText == null) return;
            statusText.text = message;
            statusText.color = isError ? ErrorColor : InfoColor;
        }

        static string FormatDate(string iso) =>
            DateTime.TryParse(iso, null, System.Globalization.DateTimeStyles.RoundtripKind, out var d)
                ? d.ToLocalTime().ToString("d MMM yyyy, HH:mm")
                : iso;
    }
}
