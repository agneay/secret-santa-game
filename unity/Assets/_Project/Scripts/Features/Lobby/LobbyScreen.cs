using System;
using System.Collections;
using System.Collections.Generic;
using System.Linq;
using System.Threading.Tasks;
using SecretSanta.Analytics;
using SecretSanta.Api;
using SecretSanta.Auth;
using SecretSanta.Features.Reveal;
using SecretSanta.Net.GraphQL;
using SecretSanta.Ui;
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
        public const int MinWishlistItems = 3;
        public const int MaxWishlistItems = 20;
        /// <summary>Seconds between quiet background refreshes, a safety net for the live subscription.</summary>
        public const float AutoRefreshSeconds = 8f;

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
        public InputField groupSearchInput;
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
        public Text wishlistHintText;
        public Button saveWishlistButton;
        public Button giftIdeasButton;
        public Text giftIdeasText;

        [Header("Draw & Reveal")]
        public Text drawStatusText;
        public Button runDrawButton;
        public Button revealInOneMinButton;
        public Button openRevealButton;
        public Button dropOutButton;
        public Button avatarButton;          // older scenes: cycles presets
        public RectTransform avatarPicker;   // unused since the Account panel; kept so older scenes load
        public Button accountButton;         // your avatar, top-left: opens the Account panel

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
        readonly Dictionary<string, IDisposable> _subscriptions = new Dictionary<string, IDisposable>();
        readonly Dictionary<string, HashSet<string>> _seenMembers = new Dictionary<string, HashSet<string>>();
        readonly List<GameObject> _memberChips = new List<GameObject>();
        string _noGroupsDefault;
        AccountPanel _account;
        string _accountAvatarShown = "\u0000";
        const string AvatarPrefKey = "ss.avatar";
        bool _refreshing;
        Coroutine _copyFlash;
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
            modeText.gameObject.SetActive(Application.isEditor || _api.IsMock); // developer label only
            groupButtonTemplate.gameObject.SetActive(false);
            _noGroupsDefault = noGroupsText.text;
            if (groupSearchInput != null) groupSearchInput.onValueChanged.AddListener(_ => OnSearchChanged());
            if (copyIdButton.GetComponent<CopyOnPress>() == null)
                copyIdButton.gameObject.AddComponent<CopyOnPress>().getText = () => _selected?.id;
            if (FindAnyObjectByType<GiftCursor>() == null) gameObject.AddComponent<GiftCursor>();
            if (FindAnyObjectByType<ShootingStars>() == null) gameObject.AddComponent<ShootingStars>();
            if (string.IsNullOrEmpty(createCurrencyInput.text)) createCurrencyInput.text = "INR";

            if (signOutButton != null) signOutButton.onClick.AddListener(OnSignOut);
            _account = AccountPanel.Create(transform);
            _account.onPickAvatar = OnPickAccountAvatar;
            _account.onSignOut = OnSignOut;
            if (accountButton != null)
            {
                accountButton.onClick.AddListener(OpenAccount);
                if (accountButton.GetComponent<HoverCursor>() == null) accountButton.gameObject.AddComponent<HoverCursor>();
            }
            RefreshAccount();
            refreshButton.onClick.AddListener(() => _ = LoadGroups());
            createButton.onClick.AddListener(OnCreate);
            joinButton.onClick.AddListener(OnJoin);
            copyIdButton.onClick.AddListener(OnCopyId);
            saveWishlistButton.onClick.AddListener(OnSaveWishlist);
            wishlistInput.onValueChanged.AddListener(_ => RefreshWishlistControls());
            if (giftIdeasButton != null) giftIdeasButton.onClick.AddListener(OnGiftIdeas); // older scenes only
            if (runDrawButton != null) runDrawButton.onClick.AddListener(OnRunDraw);
            if (revealInOneMinButton != null) revealInOneMinButton.onClick.AddListener(OnRevealInOneMinute);
            if (openRevealButton != null) openRevealButton.onClick.AddListener(OnOpenReveal);
            if (dropOutButton != null) dropOutButton.onClick.AddListener(OnDropOut);
            if (avatarButton != null) avatarButton.onClick.AddListener(OnCycleAvatar);

            OnLiveChanged(_api.IsLive);
            ShowGroup(null);
            SetStatus("", false);
            _ = LoadGroups();
            StartCoroutine(AutoRefresh());
        }

        void OnDestroy()
        {
            DisposeSubscriptions();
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
                await ApplySavedAvatar(group);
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
                await ApplySavedAvatar(group);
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
            ApplySearch();
            EnsureSubscriptions();
        }

        void RefreshGroupButtonLabels()
        {
            for (var i = 0; i < _groupButtons.Count && i < _groups.Count; i++)
            {
                var g = _groups[i];
                var selected = _selected != null && _selected.id == g.id;
                var button = _groupButtons[i];
                var label = button.GetComponentInChildren<Text>();
                // The fonts have no emoji, so plain text only
                var count = g.members?.Count ?? 0;
                label.supportRichText = true;
                label.text = $"<b>{Plain(g.name)}</b>\n<size=19>{count} {(count == 1 ? "member" : "members")}  ·  {StatusWord(g.status)}</size>";
                label.fontStyle = FontStyle.Normal;
                var skin = button.GetComponent<ButtonSkin>();
                if (skin != null) skin.SetLook(selected ? ButtonLook.Ice : ButtonLook.Glass);
                var le = button.GetComponent<LayoutElement>();
                if (le != null) le.preferredHeight = Mathf.Max(le.preferredHeight, 84f);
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

            _savedItems = new List<string>();
            wishlistInput.text = "";
            if (giftIdeasText != null) giftIdeasText.text = "";

            if (group == null) return;
            _ = LoadWishlist(group.id);
        }

        void OnGroupUpdated(Group updated)
        {
            if (updated == null) return;
            var before = _groups.Find(g => g.id == updated.id);
            Upsert(updated);

            if (_selected == null || _selected.id != updated.id)
            {
                var elsewhere = Describe(before, updated);
                if (elsewhere != null) SetStatus($"{updated.name}: {elsewhere}", false);
                return;
            }
            _selected = updated;
            ShowGroup(updated);
            RefreshGroupButtonLabels();

            var news = Describe(before, updated);
            if (news != null) SetStatus(news, false);
        }

        /// <summary>Group status in plain words instead of OPEN / DRAWN / REVEALED.</summary>
        static string FriendlyStatus(GroupStatus status) => status switch
        {
            GroupStatus.OPEN => "Open to join",
            GroupStatus.DRAWN => "Names drawn",
            GroupStatus.REVEALED => "Kickoff done",
            _ => status.ToString()
        };

        static string Describe(Group before, Group after)
        {
            if (before == null) return null;
            var beforeMembers = before.members ?? new List<Member>();
            var afterMembers = after.members ?? new List<Member>();
            var oldIds = new HashSet<string>(beforeMembers.Select(m => m.userId));
            var newIds = new HashSet<string>(afterMembers.Select(m => m.userId));
            var joined = afterMembers.Where(m => !oldIds.Contains(m.userId)).Select(m => m.displayName).ToList();
            var left = beforeMembers.Where(m => !newIds.Contains(m.userId)).Select(m => m.displayName).ToList();

            var parts = new List<string>();
            if (joined.Count > 0) parts.Add(string.Join(", ", joined) + " joined");
            if (left.Count > 0) parts.Add(string.Join(", ", left) + " left");
            if (before.status != after.status) parts.Add("status is now " + after.status);
            foreach (var m in afterMembers)
            {
                var old = beforeMembers.Find(x => x.userId == m.userId);
                if (old == null || old.avatarKey == m.avatarKey || string.IsNullOrEmpty(m.avatarKey)) continue;
                var label = AvatarCatalog.Find(m.avatarKey)?.Label;
                if (label != null) parts.Add($"{m.displayName} is now the {label}");
            }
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
            var reveal = string.IsNullOrEmpty(group.revealAt) ? "" : $"  ·  Kickoff: {FormatDate(group.revealAt)}";
            groupInfoText.text = $"Budget {group.budget} {group.currency}  ·  {FriendlyStatus(group.status)}  ·  {role}{reveal}";

            RebuildMemberChips(group, true);

            var canEditWishlist = group.status != GroupStatus.REVEALED;
            wishlistInput.interactable = canEditWishlist;
            RefreshWishlistControls();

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
                        ? (group.members.Count >= 3
                            ? $"Everyone in? Draw names when you're ready ({group.members.Count} people)."
                            : $"You need at least 3 people to draw names. {group.members.Count} so far.")
                        : "Waiting for the organiser to draw names.",
                    GroupStatus.DRAWN => _api.IsMock
                        ? "Names drawn! Press Open Reveal to try the kickoff."
                        : (string.IsNullOrEmpty(group.revealAt)
                            ? "Names drawn and sealed. The organiser will pick a time when everyone finds out together."
                            : $"Names drawn and sealed. Everyone finds out together at {FormatDate(group.revealAt)}."),
                    GroupStatus.REVEALED => "It's kickoff time! Open your envelope to see who you're buying for, then join the unwrapping race.",
                    _ => ""
                };
            }
            if (runDrawButton != null)
            {
                runDrawButton.gameObject.SetActive(isOrg && group.status == GroupStatus.OPEN);
                runDrawButton.interactable = _busy == 0 && group.members.Count >= 2;
            }
            if (revealInOneMinButton != null)
            {
                revealInOneMinButton.gameObject.SetActive(isOrg && group.status == GroupStatus.DRAWN);
                revealInOneMinButton.interactable = _busy == 0;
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
            RefreshAccount();
            if (avatarButton != null)
            {
                var myMember = group.FindMember(me);
                var preset = Ui.AvatarCatalog.Find(myMember?.avatarKey);
                var lbl = avatarButton.GetComponentInChildren<Text>();
                if (lbl != null) lbl.text = preset != null ? $"Avatar: {preset.Value.Label}" : "Pick avatar";
                avatarButton.interactable = _busy == 0;
            }
        }

        // ---------- account (avatar top-left + Account panel) ----------

        /// <summary>Your avatar: as set in the selected group, else in any group, else the last one you picked here.</summary>
        string MyAvatarKey()
        {
            var me = AuthSession.UserId;
            var key = _selected?.FindMember(me)?.avatarKey;
            if (string.IsNullOrEmpty(key))
                key = _groups.Select(g => g.FindMember(me)?.avatarKey).FirstOrDefault(k => !string.IsNullOrEmpty(k));
            if (string.IsNullOrEmpty(key)) key = PlayerPrefs.GetString(AvatarPrefKey, "");
            return AvatarCatalog.Find(key) != null ? key : null;
        }

        void OpenAccount() => _account?.Open(AuthSession.Email, MyAvatarKey(), _busy > 0);

        void RefreshAccount()
        {
            var key = MyAvatarKey();
            if (_account != null && _account.IsOpen) _account.Refresh(AuthSession.Email, key, _busy > 0);
            if (accountButton == null || _accountAvatarShown == key) return;
            _accountAvatarShown = key;
            foreach (Transform child in accountButton.transform)
                if (child.GetComponent<Text>() == null) Destroy(child.gameObject);
            foreach (var t in accountButton.GetComponentsInChildren<Text>(true)) t.gameObject.SetActive(false);
            var preset = AvatarCatalog.Find(key);
            var email = AuthSession.Email ?? "?";
            var (avatar, _) = AvatarView.Create(accountButton.transform, 64f, AvatarCatalog.LoadSprite(key),
                preset?.Color ?? new Color(0.36f, 0.66f, 1f),
                preset?.Code ?? (email.Length > 0 ? char.ToUpperInvariant(email[0]).ToString() : "?"));
            var rt = (RectTransform)avatar.transform;
            rt.anchorMin = rt.anchorMax = rt.pivot = new Vector2(0.5f, 0.5f);
            rt.anchoredPosition = Vector2.zero;
            avatar.AddComponent<PopIn>().duration = 0.35f;
        }

        /// <summary>The Account panel's avatar choice applies to every group you're in.</summary>
        async void OnPickAccountAvatar(string key)
        {
            if (_busy > 0 || AvatarCatalog.Find(key) == null) return;
            PlayerPrefs.SetString(AvatarPrefKey, key);
            PlayerPrefs.Save();
            var label = AvatarCatalog.Find(key)?.Label;
            await Run($"Setting your avatar to {label}…", async () =>
            {
                await ApplyAvatarEverywhere(key);
                SetStatus($"You're the {label} in all your groups.", false);
            });
            RefreshAccount();
        }

        async Task ApplyAvatarEverywhere(string key)
        {
            var me = AuthSession.UserId;
            foreach (var g in _groups.ToList())
            {
                if (g.FindMember(me)?.avatarKey == key) continue;
                var updated = await _api.SetAvatarAsync(g.id, key);
                if (updated != null) OnGroupUpdated(updated);
            }
        }

        /// <summary>A group you just made or joined gets the avatar you picked in the Account panel.</summary>
        async Task ApplySavedAvatar(Group group)
        {
            var key = PlayerPrefs.GetString(AvatarPrefKey, "");
            if (group == null || AvatarCatalog.Find(key) == null) return;
            if (group.FindMember(AuthSession.UserId)?.avatarKey == key) return;
            var updated = await _api.SetAvatarAsync(group.id, key);
            if (updated != null) OnGroupUpdated(updated);
        }

        async void OnCycleAvatar()
        {
            if (_selected == null) return;
            var groupId = _selected.id;
            var current = _selected.FindMember(AuthSession.UserId)?.avatarKey;
            var next = Ui.AvatarCatalog.NextKey(current);
            await Run($"Setting avatar ({Ui.AvatarCatalog.Find(next)?.Label})…", async () =>
            {
                var updated = await _api.SetAvatarAsync(groupId, next);
                OnGroupUpdated(updated);
                SetStatus($"Avatar updated to {Ui.AvatarCatalog.Find(next)?.Label}.", false);
            });
        }

        async void OnRunDraw()
        {
            if (_selected == null) return;
            var groupId = _selected.id;
            await Run("Drawing names…", async () =>
            {
                var updated = await _api.RunDrawAsync(groupId);
                AnalyticsService.Track("draw_run", groupId);
                OnGroupUpdated(updated);
                SetStatus("Names drawn! Nobody knows who they're buying for yet, not even you. Set a kickoff time so everyone finds out together.", false);
            });
        }

        async void OnRevealInOneMinute()
        {
            if (_selected == null) return;
            var groupId = _selected.id;
            var at = DateTime.UtcNow.AddSeconds(60)
                .ToString("yyyy-MM-ddTHH:mm:ssZ", System.Globalization.CultureInfo.InvariantCulture);
            await Run("Setting the kickoff for 1 minute from now…", async () =>
            {
                var updated = await _api.SetRevealAtAsync(groupId, at);
                OnGroupUpdated(updated);
                SetStatus($"Kickoff at {FormatDate(at)}. Everyone sees their match at the same moment, so keep the game open!", false);
            });
        }

        async void OnOpenReveal()
        {
            if (_selected == null) return;
            if (_selected.status == GroupStatus.DRAWN && _api is MockSecretSantaApi mock)
            {
                await Run("Starting the kickoff (practice mode)…", async () =>
                {
                    var updated = await mock.TriggerMockRevealAsync(_selected.id);
                    OnGroupUpdated(updated);
                });
            }
            if (_selected == null || _selected.status != GroupStatus.REVEALED) return;
            GameContext.SelectedGroup = _selected;
            if (Application.CanStreamedLevelBeLoaded(RevealScreen.SceneName))
                SnowSwirl.LoadScene(RevealScreen.SceneName);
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
                RefreshWishlistControls();
                SetStatus(_savedItems.Count == 0
                    ? $"Add at least {MinWishlistItems} wishes, one per line, then save."
                    : $"Wishlist loaded ({_savedItems.Count} items).", false);
            });
        }

        List<string> ParseWishlist() =>
            wishlistInput.text
                .Split('\n')
                .Select(s => s.Trim())
                .Where(s => s.Length > 0)
                .Distinct(StringComparer.OrdinalIgnoreCase)
                .ToList();

        void RefreshWishlistControls()
        {
            var canEdit = _selected != null && _selected.status != GroupStatus.REVEALED;
            var count = wishlistInput != null ? ParseWishlist().Count : 0;
            if (saveWishlistButton != null)
                saveWishlistButton.interactable = _busy == 0 && canEdit && count >= MinWishlistItems;
            if (wishlistHintText != null)
            {
                if (!canEdit)
                    wishlistHintText.text = _selected != null ? "Your wishlist is locked after the kickoff." : "";
                else if (count < MinWishlistItems)
                    wishlistHintText.text = $"Add at least {MinWishlistItems} wishes ({count}/{MinWishlistItems}). Your Santa unlocks them by playing the race!";
                else
                    wishlistHintText.text = $"{count} wishes ready — your Santa unlocks them by playing the race!";
            }
        }

        async void OnSaveWishlist()
        {
            if (_selected == null) return;
            var items = ParseWishlist();
            if (items.Count < MinWishlistItems)
            {
                SetStatus($"Add at least {MinWishlistItems} wishes. Your Santa unlocks them by playing the race!", true);
                return;
            }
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
            RefreshWishlistControls();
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
            WebClipboard.Copy(_selected.id); // WebGL: CopyOnPress already armed the browser copy
            SetStatus($"Copied the invite ID for \"{_selected.name}\". Send it to your friends.", false);
            if (_copyFlash != null) StopCoroutine(_copyFlash);
            _copyFlash = StartCoroutine(FlashCopied());
        }

        IEnumerator FlashCopied()
        {
            var label = copyIdButton.GetComponentInChildren<Text>();
            var skin = copyIdButton.GetComponent<ButtonSkin>();
            if (label != null) label.text = "Copied!";
            if (skin != null) skin.SetLook(ButtonLook.Pine);
            yield return new WaitForSecondsRealtime(1.6f);
            if (label != null) label.text = "Copy";
            if (skin != null) skin.SetLook(ButtonLook.Ice);
            _copyFlash = null;
        }

        void OnSignOut()
        {
            DisposeSubscriptions();
            Services.Auth.SignOut();
        }

        // ---------- members ----------

        void RebuildMemberChips(Group group, bool animate)
        {
            foreach (var chip in _memberChips)
                if (chip != null) Destroy(chip);
            _memberChips.Clear();

            var members = group.members ?? new List<Member>();
            membersText.text = $"{members.Count} {(members.Count == 1 ? "member" : "members")}";
            var parent = membersText.transform.parent;
            var me = AuthSession.UserId;
            var query = SearchQuery();
            var firstLook = !_seenMembers.TryGetValue(group.id, out var seen);
            if (firstLook) seen = _seenMembers[group.id] = new HashSet<string>();

            for (var i = 0; i < members.Count; i++)
            {
                var m = members[i];
                var tags = new List<(string, Color)>();
                if (m.userId == group.organiserId) tags.Add(("organiser", MemberChips.OrganiserTag));
                if (m.userId == me) tags.Add(("you", MemberChips.YouTag));
                var city = string.IsNullOrEmpty(m.city) ? "" : $"  ·  {m.city}";
                var highlight = query.Length > 0 && (m.displayName ?? "").ToLowerInvariant().Contains(query);
                var chip = MemberChips.Create(parent, m.displayName ?? "?", city, tags.ToArray(), highlight, m.avatarKey);
                _memberChips.Add(chip);

                var isNew = !firstLook && !seen.Contains(m.userId);
                if (animate && (firstLook || isNew))
                {
                    var pop = chip.AddComponent<PopIn>();
                    pop.delay = isNew ? 0f : i * 0.06f;
                    pop.sparkle = isNew;
                }
                seen.Add(m.userId);
            }
        }

        // ---------- search ----------

        string SearchQuery() => groupSearchInput == null ? "" : groupSearchInput.text.Trim().ToLowerInvariant();

        void OnSearchChanged()
        {
            ApplySearch();
            if (_selected != null) RebuildMemberChips(_selected, false);
        }

        void ApplySearch()
        {
            var query = SearchQuery();
            var visible = 0;
            for (var i = 0; i < _groupButtons.Count && i < _groups.Count; i++)
            {
                var g = _groups[i];
                var match = query.Length == 0
                            || (g.name ?? "").ToLowerInvariant().Contains(query)
                            || (g.id ?? "").ToLowerInvariant().StartsWith(query)
                            || (g.members != null && g.members.Any(m => (m.displayName ?? "").ToLowerInvariant().Contains(query)));
                _groupButtons[i].gameObject.SetActive(match);
                if (match) visible++;
            }

            if (_groups.Count == 0)
            {
                noGroupsText.text = _noGroupsDefault;
                noGroupsText.gameObject.SetActive(true);
            }
            else if (visible == 0)
            {
                noGroupsText.text = $"No groups or members match \"{groupSearchInput.text.Trim()}\".";
                noGroupsText.gameObject.SetActive(true);
            }
            else noGroupsText.gameObject.SetActive(false);
        }

        // ---------- live updates ----------

        void EnsureSubscriptions()
        {
            if (_api == null) return;
            var ids = new HashSet<string>(_groups.Select(g => g.id));
            foreach (var id in _subscriptions.Keys.Where(k => !ids.Contains(k)).ToList())
            {
                _subscriptions[id]?.Dispose();
                _subscriptions.Remove(id);
            }
            foreach (var id in ids)
            {
                if (_subscriptions.ContainsKey(id)) continue;
                _subscriptions[id] = _api.SubscribeToGroup(id, OnGroupUpdated,
                    error => Debug.LogWarning($"[Lobby] Live updates for {id}: {error}"));
            }
        }

        void DisposeSubscriptions()
        {
            foreach (var sub in _subscriptions.Values) sub?.Dispose();
            _subscriptions.Clear();
        }

        /// <summary>Quietly re-reads the groups now and then, so joins show up even if a live message is missed.</summary>
        IEnumerator AutoRefresh()
        {
            var wait = new WaitForSecondsRealtime(AutoRefreshSeconds);
            while (true)
            {
                yield return wait;
                if (_busy == 0) _ = SilentRefresh();
            }
        }

        void OnApplicationFocus(bool focus)
        {
            if (focus && _api != null && _busy == 0) _ = SilentRefresh();
        }

        async Task SilentRefresh()
        {
            if (_refreshing) return;
            _refreshing = true;
            try
            {
                var latest = await _api.MyGroupsAsync();
                if (this == null) return;
                foreach (var g in latest)
                {
                    var old = _groups.Find(x => x.id == g.id);
                    if (old == null || Changed(old, g)) OnGroupUpdated(g);
                }
                var ids = new HashSet<string>(latest.Select(g => g.id));
                if (_groups.RemoveAll(g => !ids.Contains(g.id)) > 0)
                {
                    RebuildGroupList();
                    if (_selected != null && !ids.Contains(_selected.id)) Select(_groups.FirstOrDefault());
                }
            }
            catch (Exception e)
            {
                Debug.LogWarning("[Lobby] Background refresh failed: " + e.Message);
            }
            finally
            {
                _refreshing = false;
            }
        }

        static bool Changed(Group a, Group b)
        {
            if (a.status != b.status || a.name != b.name || a.revealAt != b.revealAt) return true;
            var am = a.members ?? new List<Member>();
            var bm = b.members ?? new List<Member>();
            if (am.Count != bm.Count) return true;
            // compare each member, not just who is in the group: avatars, names and cities change too
            var before = am.ToDictionary(m => m.userId ?? "", m => m);
            foreach (var m in bm)
            {
                if (!before.TryGetValue(m.userId ?? "", out var old)) return true;
                if (old.avatarKey != m.avatarKey || old.displayName != m.displayName || old.city != m.city) return true;
            }
            return false;
        }

        static string Plain(string text) => (text ?? "").Replace("<", "‹").Replace(">", "›");

        static string StatusWord(GroupStatus status) => status switch
        {
            GroupStatus.OPEN => "open",
            GroupStatus.DRAWN => "names drawn",
            GroupStatus.REVEALED => "revealed!",
            _ => status.ToString().ToLowerInvariant()
        };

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
                if (b != null) b.interactable = idle;
            RefreshWishlistControls();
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
