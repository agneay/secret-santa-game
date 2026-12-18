using System.Collections;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    [RequireComponent(typeof(Button))]
    public sealed class ElfButtonTrigger : MonoBehaviour, IPointerEnterHandler, IPointerClickHandler
    {
        ElfButtonStage Stage => GetComponentInParent<Canvas>()?.GetComponent<ElfButtonStage>();
        public void OnPointerEnter(PointerEventData e) => Stage?.Visit((RectTransform)transform, false);
        public void OnPointerClick(PointerEventData e) => Stage?.Visit((RectTransform)transform, true);
    }
}
