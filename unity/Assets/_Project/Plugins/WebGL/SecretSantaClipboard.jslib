// Clipboard bridge for WebClipboard.cs (WebGL builds only).
// Browsers only allow clipboard writes inside a real user gesture, but Unity handles input a
// frame later. So the button arms a copy on pointer-down, and the browser's own pointer-up
// (a genuine gesture) performs it.
var SecretSantaClipboard = {
  $ssclip: {
    fallback: function (text) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.top = '0';
      ta.style.left = '0';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      try { document.execCommand('copy'); } catch (e) {}
      document.body.removeChild(ta);
    },
    write: function (text) {
      if (navigator.clipboard && window.isSecureContext) {
        navigator.clipboard.writeText(text).catch(function () { ssclip.fallback(text); });
      } else {
        ssclip.fallback(text);
      }
    }
  },

  SsClip_Arm: function (textPtr) {
    var text = UTF8ToString(textPtr);
    var done = false;
    var copy = function () {
      if (done) return;
      done = true;
      document.removeEventListener('pointerup', copy, true);
      document.removeEventListener('touchend', copy, true);
      ssclip.write(text);
    };
    document.addEventListener('pointerup', copy, true);
    document.addEventListener('touchend', copy, true);
  }
};

autoAddDeps(SecretSantaClipboard, '$ssclip');
mergeInto(LibraryManager.library, SecretSantaClipboard);
