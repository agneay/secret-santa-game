using UnityEngine;
using UnityEngine.EventSystems;

namespace SecretSanta.Ui
{
    /// <summary>Gives any clickable thing the cursor's hover look (the gift lid pops open).</summary>
    public sealed class HoverCursor : MonoBehaviour, IPointerEnterHandler, IPointerExitHandler
    {
        public void OnPointerEnter(PointerEventData e) => GiftCursor.SetHover(true);
        public void OnPointerExit(PointerEventData e) => GiftCursor.SetHover(false);
        void OnDisable() => GiftCursor.SetHover(false);
    }
}
