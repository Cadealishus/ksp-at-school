// Small stand-ins for four helper mods that many other mods need: ToolbarController, ClickThroughBlocker,
// KSP_Log and SpaceTuxUtility. Written from scratch, only with what mods really call. Whoever imports
// the real helper mod gets the real one.
using System;
using System.Collections.Generic;
using System.IO;
using KSP.UI.Screens;
using UnityEngine;

namespace ToolbarControl_NS
{
    public static class ToolbarManager { public static bool ToolbarAvailable { get { return false; } } }

    // A button in the game's own toolbar.
    public class ToolbarControl : MonoBehaviour
    {
        public delegate void TC_ClickHandler();
        TC_ClickHandler whenOn, whenOff, whenOver, whenOut, whenEnabled, whenDisabled; Callback left, right;
        ApplicationLauncher.AppScenes scenes; string pictureOn, pictureOff, tip; bool isOn, enabledNow = true, wanted; ApplicationLauncherButton button; Rect mouse;

        public static bool RegisterMod(string space, string name = "", bool blizzy = false, bool stock = true, bool none = true) { return true; }
        public static bool BlizzyActive(string space, bool? set = null) { return false; }
        public static bool StockActive(string space, bool? set = null) { return true; }
        public static bool LoadImageFromFile(ref Texture2D picture, string path)
        {
            foreach (string end in new string[] { "", ".png", ".jpg", ".gif", ".dds" })
            {
                if (!File.Exists(path + end)) continue;
                byte[] file = File.ReadAllBytes(path + end); if (file.Length > 128 && file[0] == 'D' && file[1] == 'D' && file[2] == 'S') return LoadDds(ref picture, file);
                if (picture == null) picture = new Texture2D(2, 2); return ImageConversion.LoadImage(picture, file);
            }
            return false;
        }
        static bool LoadDds(ref Texture2D picture, byte[] file)
        {
            int h = BitConverter.ToInt32(file, 12), w = BitConverter.ToInt32(file, 16), code = BitConverter.ToInt32(file, 84); bool small = code == 0x31545844; if (!small && code != 0x35545844) return false;
            byte[] data = new byte[(w + 3) / 4 * ((h + 3) / 4) * (small ? 8 : 16)]; if (file.Length < 128 + data.Length) return false;
            Array.Copy(file, 128, data, 0, data.Length); picture = new Texture2D((w + 3) / 4 * 4, (h + 3) / 4 * 4, small ? TextureFormat.DXT1 : TextureFormat.DXT5, false); picture.LoadRawTextureData(data); picture.Apply(false, false); return true;
        }
        static Texture Picture(string path)
        {
            Texture2D t = GameDatabase.Instance.GetTexture(path, false); if (t != null) return t;
            return LoadImageFromFile(ref t, KSPUtil.ApplicationRootPath + "GameData/" + path) ? t : new Texture2D(38, 38);
        }

        public void AddToAllToolbars(TC_ClickHandler on, TC_ClickHandler off, ApplicationLauncher.AppScenes where, string space, string id, string large, string small, string tip = "") { Add(on, off, where, large, large, tip); }
        public void AddToAllToolbars(TC_ClickHandler on, TC_ClickHandler off, ApplicationLauncher.AppScenes where, string space, string id, string largeOn, string largeOff, string smallOn, string smallOff, string tip = "") { Add(on, off, where, largeOn, largeOff, tip); }
        public void AddToAllToolbars(TC_ClickHandler on, TC_ClickHandler off, TC_ClickHandler over, TC_ClickHandler hoverOut, TC_ClickHandler enable, TC_ClickHandler disable, ApplicationLauncher.AppScenes where, string space, string id, string large, string small, string tip = "") { whenOver = over; whenOut = hoverOut; whenEnabled = enable; whenDisabled = disable; Add(on, off, where, large, large, tip); }
        public void AddToAllToolbars(TC_ClickHandler on, TC_ClickHandler off, TC_ClickHandler over, TC_ClickHandler hoverOut, TC_ClickHandler enable, TC_ClickHandler disable, ApplicationLauncher.AppScenes where, string space, string id, string largeOn, string largeOff, string smallOn, string smallOff, string tip = "") { whenOver = over; whenOut = hoverOut; whenEnabled = enable; whenDisabled = disable; Add(on, off, where, largeOn, largeOff, tip); }
        void Add(TC_ClickHandler on, TC_ClickHandler off, ApplicationLauncher.AppScenes where, string a, string b, string text) { whenOn = on; whenOff = off; scenes = where; pictureOn = a; pictureOff = b; tip = text; wanted = true; }
        public void AddLeftRightClickCallbacks(Callback onLeft, Callback onRight) { left = onLeft; right = onRight; if (button != null) { button.onLeftClick = left; button.onRightClick = right; } }

        static void Run(TC_ClickHandler f) { if (f != null) f(); }
        void TurnedOn() { isOn = true; Show(); Run(whenOn); }
        void TurnedOff() { isOn = false; Show(); Run(whenOff); }
        void Over() { Run(whenOver); }
        void Out() { Run(whenOut); }
        void WasEnabled() { Run(whenEnabled); }
        void WasDisabled() { Run(whenDisabled); }
        void Show() { if (button != null) button.SetTexture(Picture(isOn ? pictureOn : pictureOff)); }
        void Update()
        {
            if (!wanted || button != null || !ApplicationLauncher.Ready) return;
            button = ApplicationLauncher.Instance.AddModApplication(TurnedOn, TurnedOff, Over, Out, WasEnabled, WasDisabled, scenes, Picture(isOn ? pictureOn : pictureOff));
            if (left != null) button.onLeftClick = left; if (right != null) button.onRightClick = right;
            if (isOn) button.SetTrue(false); if (!enabledNow) button.Disable(false);
        }
        public bool Enabled { get { return enabledNow; } set { SetEnabled(value); } }
        void SetEnabled(bool on) { enabledNow = on; if (button == null) return; if (on) button.Enable(false); else button.Disable(false); }
        public void SetTexture(string large, string small) { pictureOn = pictureOff = large; Show(); }
        public void SetTrue() { SetTrue(false); }
        public void SetTrue(bool tell) { isOn = true; if (button != null) button.SetTrue(tell); else if (tell) TurnedOn(); }
        public void SetFalse() { SetFalse(false); }
        public void SetFalse(bool tell) { isOn = false; if (button != null) button.SetFalse(tell); else if (tell) TurnedOff(); }
        public void OnDestroy() { wanted = false; if (button != null) { ApplicationLauncher.Instance.RemoveModApplication(button); button = null; } }
    }
}

namespace ClickThroughFix
{
    public static class ClickThruBlocker
    {
        public static Rect GUILayoutWindow(int id, Rect r, GUI.WindowFunction f, string t, params GUILayoutOption[] o) { return GUILayout.Window(id, r, f, t, o); }
        public static Rect GUILayoutWindow(int id, Rect r, GUI.WindowFunction f, string t, GUIStyle s, params GUILayoutOption[] o) { return GUILayout.Window(id, r, f, t, s, o); }
        public static Rect GUILayoutWindow(int id, Rect r, GUI.WindowFunction f, GUIContent t, GUIStyle s, params GUILayoutOption[] o) { return GUILayout.Window(id, r, f, t, s, o); }
        public static Rect GUIWindow(int id, Rect r, GUI.WindowFunction f, string t) { return GUI.Window(id, r, f, t, GUI.skin.window); }
        public static Rect GUIWindow(int id, Rect r, GUI.WindowFunction f, string t, GUIStyle s) { return GUI.Window(id, r, f, t, s); }
        public static Rect GUIWindow(int id, Rect r, GUI.WindowFunction f, GUIContent t, GUIStyle s) { return GUI.Window(id, r, f, t, s); }
        public static Rect GUIWindow(int id, Rect r, GUI.WindowFunction f, Texture t, GUIStyle s) { return GUI.Window(id, r, f, new GUIContent(t), s); }
    }
}

namespace KSP_Log
{
    public class Log
    {
        public enum LEVEL { OFF = 0, ERROR = 1, WARNING = 2, INFO = 3, DETAIL = 4, TRACE = 5 }
        readonly string name; LEVEL level;
        public Log(string name) : this(name, LEVEL.INFO) { }
        public Log(string name, LEVEL level) { this.name = name; this.level = level; }
        public void SetLevel(LEVEL l) { level = l; }
        public void Info(string s) { if (level >= LEVEL.INFO) Debug.Log("[" + name + "] " + s); }
        public void Detail(string s) { if (level >= LEVEL.DETAIL) Debug.Log("[" + name + "] " + s); }
        public void Trace(string s) { if (level >= LEVEL.TRACE) Debug.Log("[" + name + "] " + s); }
        public void Warning(string s) { if (level >= LEVEL.WARNING) Debug.LogWarning("[" + name + "] " + s); }
        public void Error(string s) { if (level >= LEVEL.ERROR) Debug.LogError("[" + name + "] " + s); }
    }
}

namespace SpaceTuxUtility
{
    public static class WindowHelper { static readonly Dictionary<string, int> ids = new Dictionary<string, int>(); public static int NextWindowId(string name) { int id; if (!ids.TryGetValue(name, out id)) ids[name] = id = 1946120 + ids.Count; return id; } }
    public static class HasMod { public static bool hasMod(string name) { foreach (AssemblyLoader.LoadedAssembly a in AssemblyLoader.loadedAssemblies) if (string.Compare(a.name, name, true) == 0) return true; return false; } }
    public static class ConfigNodeUtils
    {
        public static string SafeLoad(this ConfigNode n, string key, string other) { return n != null && n.HasValue(key) ? n.GetValue(key) : other; }
        public static bool SafeLoad(this ConfigNode n, string key, bool other) { bool v; return bool.TryParse(SafeLoad(n, key, ""), out v) ? v : other; }
        public static int SafeLoad(this ConfigNode n, string key, int other) { int v; return int.TryParse(SafeLoad(n, key, ""), out v) ? v : other; }
        public static float SafeLoad(this ConfigNode n, string key, float other) { float v; return float.TryParse(SafeLoad(n, key, ""), out v) ? v : other; }
        public static double SafeLoad(this ConfigNode n, string key, double other) { double v; return double.TryParse(SafeLoad(n, key, ""), out v) ? v : other; }
    }
}
