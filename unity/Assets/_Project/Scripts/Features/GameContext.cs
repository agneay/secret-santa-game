using SecretSanta.Api;

namespace SecretSanta.Features
{
    /// <summary>Holds the currently selected group across Lobby -> Reveal -> Party scene transitions.</summary>
    public static class GameContext
    {
        public static Group SelectedGroup { get; set; }

        [UnityEngine.RuntimeInitializeOnLoadMethod(UnityEngine.RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics() => SelectedGroup = null;
    }
}
