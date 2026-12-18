using System.Collections;
using UnityEngine;
using UnityEngine.EventSystems;
using UnityEngine.UI;

namespace SecretSanta.Ui
{
    /// <summary>Places the imported Legacy-animated elf in front of the screen-space UI.</summary>
    public sealed class ElfButtonStage : MonoBehaviour
    {
        public GameObject elfPrefab;
        GameObject _elf;
        Animation _animation;
        Camera _camera;
        Coroutine _motion;

        void Start()
        {
            _camera = GetComponent<Canvas>().worldCamera;
            if (elfPrefab == null || _camera == null) return;
            _elf = Instantiate(elfPrefab);
            _elf.name = "Interactive Elf";
            _elf.transform.localScale = Vector3.one * .55f;
            _animation = _elf.GetComponentInChildren<Animation>();
            _elf.SetActive(false);
        }

        public void Visit(RectTransform button, bool celebrate)
        {
            if (_elf == null) return;
            if (_motion != null) StopCoroutine(_motion);
            _motion = StartCoroutine(Perform(button, celebrate));
        }

        IEnumerator Perform(RectTransform button, bool celebrate)
        {
            _elf.SetActive(true);
            var screen = RectTransformUtility.WorldToScreenPoint(_camera, button.position);
            var target = _camera.ScreenToWorldPoint(new Vector3(screen.x, screen.y, 5.5f));
            target += Vector3.up * .65f;
            var start = target + new Vector3(-2.3f, -.35f, 0);
            _elf.transform.position = start;
            _elf.transform.rotation = Quaternion.Euler(0, 35, 0);
            Play("walk");
            for (var t = 0f; t < 1f; t += Time.unscaledDeltaTime / .62f)
            {
                _elf.transform.position = Vector3.Lerp(start, target, t);
                yield return null;
            }
            _elf.transform.position = target;
            Play(celebrate ? "interact" : "wave");
            yield return new WaitForSecondsRealtime(celebrate ? 1.05f : .7f);
            _elf.SetActive(false);
            _motion = null;
        }

        void Play(string clip) { if (_animation != null && _animation.GetClip(clip) != null) _animation.Play(clip); }
    }

    [RequireComponent(typeof(Button))]
    public sealed class ElfButtonTrigger : MonoBehaviour, IPointerEnterHandler, IPointerClickHandler
    {
        ElfButtonStage Stage => GetComponentInParent<Canvas>()?.GetComponent<ElfButtonStage>();
        public void OnPointerEnter(PointerEventData e) => Stage?.Visit((RectTransform)transform, false);
        public void OnPointerClick(PointerEventData e) => Stage?.Visit((RectTransform)transform, true);
    }
}
