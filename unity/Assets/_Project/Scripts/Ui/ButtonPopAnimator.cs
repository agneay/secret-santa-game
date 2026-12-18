using UnityEngine;
using UnityEngine.EventSystems;

namespace SecretSanta.Ui
{
    /// <summary>Small hover and press motion for UGUI buttons, without an animation package.</summary>
    public sealed class ButtonPopAnimator : MonoBehaviour, IPointerEnterHandler, IPointerExitHandler, IPointerDownHandler, IPointerUpHandler
    {
        [SerializeField] float hoverScale = 1.045f;
        [SerializeField] float pressScale = 0.94f;
        [SerializeField] float responseSpeed = 16f;

        Vector3 _baseScale;
        float _target = 1f;

        void Awake() => _baseScale = transform.localScale;

        void Update()
        {
            transform.localScale = Vector3.Lerp(transform.localScale, _baseScale * _target,
                1f - Mathf.Exp(-responseSpeed * Time.unscaledDeltaTime));
        }

        public void OnPointerEnter(PointerEventData eventData) => _target = hoverScale;
        public void OnPointerExit(PointerEventData eventData) => _target = 1f;
        public void OnPointerDown(PointerEventData eventData) => _target = pressScale;
        public void OnPointerUp(PointerEventData eventData) => _target = hoverScale;
    }
}
