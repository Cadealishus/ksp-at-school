// What plugins expect from C# and Unity, but the browser version of the game no longer has.
//
// Unity leaves everything out of a WebGL build that the game itself never calls. When a
// plugin calls such a function, classes.js looks for it here:
//   UnityEngine.Vector3.LerpUnclamped(a, b, t)  ->  Extra.UnityEngine_Vector3.LerpUnclamped(a, b, t)
//   camera.CopyFrom(other)                      ->  Extra.UnityEngine_Camera.CopyFrom(camera, other)
//   new DateTime(...)                           ->  Extra.System_DateTime.New(...)
// Missing classes are found by their full name. Some things only exist inside Unity's engine
// (a few sound and particle settings). Those do nothing here, so the rest of the mod works.
//
// Build with build.sh, which writes extras.b64.
using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.IO;
using UnityEngine;

namespace UnityEngine
{
    public enum CollisionDetectionMode { Discrete, Continuous, ContinuousDynamic, ContinuousSpeculative }
    public enum AnimationCullingType { AlwaysAnimate, BasedOnRenderers, BasedOnClipBounds, BasedOnUserBounds }
    public enum GradientMode { Blend, Fixed, PerceptualBlend }
    public enum LineAlignment { View, TransformZ }
    public enum LineTextureMode { Stretch, Tile, DistributePerSegment, RepeatPerSegment }
    public enum ParticleSystemScalingMode { Hierarchy, Local, Shape }
    public enum ParticleSystemSortMode { None, Distance, OldestInFront, YoungestInFront }
    public enum ParticleSystemShapeType { Sphere, SphereShell, Hemisphere, HemisphereShell, Cone, Box, Mesh, ConeShell, ConeVolume, ConeVolumeShell, Circle, CircleEdge, SingleSidedEdge, MeshRenderer, SkinnedMeshRenderer, BoxShell, BoxEdge, Donut, Rectangle, Sprite, SpriteRenderer }
    public class WaitUntil : CustomYieldInstruction { readonly Func<bool> test; public WaitUntil(Func<bool> test) { this.test = test; } public override bool keepWaiting { get { return !test(); } } }
    public class WaitWhile : CustomYieldInstruction { readonly Func<bool> test; public WaitWhile(Func<bool> test) { this.test = test; } public override bool keepWaiting { get { return test(); } } }
    public class AudioLowPassFilter : MonoBehaviour { public float cutoffFrequency { get; set; } public float lowpassResonanceQ { get; set; } }

    // A trail is a line that follows its object.
    public class TrailRenderer : MonoBehaviour
    {
        LineRenderer line; readonly List<Vector3> places = new List<Vector3>(); readonly List<float> times = new List<float>(); Material look; Color from = new Color(1, 1, 1, 1), to = new Color(1, 1, 1, 0);
        float start = 1, end = 1, life = 5, step = 0.1f; bool on = true;
        public float time { get { return life; } set { life = value; } }
        public float startWidth { get { return start; } set { start = value; if (line != null) line.startWidth = value; } }
        public float endWidth { get { return end; } set { end = value; if (line != null) line.endWidth = value; } }
        public AnimationCurve widthCurve { set { startWidth = value.Evaluate(0); endWidth = value.Evaluate(1); } }
        public Gradient colorGradient { set { startColor = value.Evaluate(0); endColor = value.Evaluate(1); } }
        public float widthMultiplier { get { return 1; } set { startWidth = value; endWidth = value; } }
        public float minVertexDistance { get { return step; } set { step = value; } }
        public bool autodestruct { get; set; }
        public bool emitting { get { return on; } set { on = value; } }
        public Color startColor { get { return from; } set { from = value; if (line != null) line.startColor = value; } }
        public Color endColor { get { return to; } set { to = value; if (line != null) line.endColor = value; } }
        public Material material { get { return look; } set { look = value; if (line != null) line.material = value; } }
        public Material sharedMaterial { get { return look; } set { material = value; } }
        public void Clear() { places.Clear(); times.Clear(); if (line != null) line.positionCount = 0; }
        void LateUpdate()
        {
            if (line == null)
            {
                line = new GameObject("trail").AddComponent<LineRenderer>(); line.useWorldSpace = true; line.startWidth = start; line.endWidth = end; line.startColor = from; line.endColor = to; if (look != null) line.material = look;
            }
            Vector3 here = transform.position; float now = Time.time;
            while (times.Count > 0 && now - times[times.Count - 1] > life) { times.RemoveAt(times.Count - 1); places.RemoveAt(places.Count - 1); }
            if (on && (places.Count == 0 || (places[0] - here).magnitude >= step)) { places.Insert(0, here); times.Insert(0, now); }
            line.positionCount = places.Count; for (int i = 0; i < places.Count; i++) line.SetPosition(i, places[i]);
        }
        void OnDisable() { if (line != null) line.enabled = false; }
        void OnEnable() { if (line != null) { Clear(); line.enabled = true; } }
        void OnDestroy() { if (line != null) UnityEngine.Object.Destroy(line.gameObject); }
    }
}
namespace UnityEngine.Rendering
{
    public enum LightProbeUsage { Off = 0, BlendProbes = 1, UseProxyVolume = 2, CustomProvided = 4 }
    public enum AmbientMode { Skybox = 0, Trilight = 1, Flat = 3, Custom = 4 }
}
namespace System.IO { public class InvalidDataException : SystemException { public InvalidDataException() : base("The data is damaged.") { } public InvalidDataException(string m) : base(m) { } public InvalidDataException(string m, Exception e) : base(m, e) { } } }

// These are used although the game has the function too, because plugins need a little more from it.
namespace Instead
{
    public static partial class UnityEngine_Material
    {
        // Some mods bring shaders that only work on Windows. Then the game's own one of that name, or something that glows, has to do.
        public static Material New(Shader s)
        {
            if (s != null && !s.isSupported) { Shader own = Shader.Find(s.name); s = own != null && own.isSupported ? own : null; }
            return new Material(s != null ? s : Shader.Find("KSP/Particles/Additive"));
        }
    }
    public static partial class UnityEngine_AssetBundle
    {
        public static AssetBundle LoadFromMemory(byte[] file) { return Extra.UnityEngine_AssetBundle.Open(file); }
        public static UnityEngine.Object LoadAsset(AssetBundle b, string n) { UnityEngine.Object o = b.LoadAsset(n); Extra.UnityEngine_AssetBundle.Repair(); return o; }
        public static UnityEngine.Object LoadAsset(AssetBundle b, string n, Type t) { UnityEngine.Object o = b.LoadAsset(n, t); Extra.UnityEngine_AssetBundle.Repair(); return o; }
        public static T LoadAsset<T>(AssetBundle b, string n) where T : UnityEngine.Object { T o = b.LoadAsset<T>(n); Extra.UnityEngine_AssetBundle.Repair(); return o; }
    }
    public static class UnityEngine_AsyncOperation
    {
        public static bool get_isDone(AsyncOperation o) { return Extra.UnityEngine_AssetBundle.asked.ContainsKey(o) || o.isDone; }
        public static float get_progress(AsyncOperation o) { return Extra.UnityEngine_AssetBundle.asked.ContainsKey(o) ? 1 : o.progress; }
        public static void add_completed(AsyncOperation o, Action<AsyncOperation> f) { if (Extra.UnityEngine_AssetBundle.asked.ContainsKey(o)) f(o); else o.completed += f; }
    }
    // On a desktop, "file://" addresses can be read at once, and mods count on it. Here the game would wait forever, so their files are read directly.
    public static partial class UnityEngine_WWW
    {
        class Local { public byte[] data; public string path; public AssetBundle bundle; }
        static readonly Dictionary<WWW, Local> files = new Dictionary<WWW, Local>();
        public static WWW New(string url)
        {
            if (url == null || !url.StartsWith("file:")) return new WWW(url);
            string path = Path.GetFullPath("/" + url.Substring(5).TrimStart('/').Replace("%20", " ")); WWW w = new WWW("file:///");
            files[w] = new Local { path = path, data = File.Exists(path) ? File.ReadAllBytes(path) : null };
            return w;
        }
        static bool Mine(WWW w, out Local f) { return files.TryGetValue(w, out f); }
        public static bool get_isDone(WWW w) { Local f; return Mine(w, out f) || w.isDone; }
        public static float get_progress(WWW w) { return get_isDone(w) ? 1 : 0; }
        public static string get_error(WWW w) { Local f; return Mine(w, out f) ? f.data == null ? "404 Not Found" : null : w.error; }
        public static string get_url(WWW w) { Local f; return Mine(w, out f) ? "file://" + f.path : w.url; }
        public static byte[] get_bytes(WWW w) { Local f; return Mine(w, out f) ? f.data ?? new byte[0] : w.bytes; }
        public static string get_text(WWW w) { Local f; return Mine(w, out f) ? f.data == null ? "" : System.Text.Encoding.UTF8.GetString(f.data) : w.text; }
        public static Texture2D get_texture(WWW w) { Local f; if (!Mine(w, out f)) return w.texture; Texture2D t = new Texture2D(2, 2); if (f.data != null) ImageConversion.LoadImage(t, f.data); return t; }
        public static void LoadImageIntoTexture(WWW w, Texture2D t) { ImageConversion.LoadImage(t, get_bytes(w)); }
        // some plugins ask twice, and the same file can be open only once
        public static AssetBundle get_assetBundle(WWW w) { Local f; if (!Mine(w, out f)) return Extra.UnityEngine_AssetBundle.Open(w.bytes); return f.bundle != null ? f.bundle : f.bundle = Extra.UnityEngine_AssetBundle.Open(f.data); }
        public static AudioClip GetAudioClip(WWW w)
        {
            Local f; if (!Mine(w, out f)) return w.GetAudioClip();
            int from = f.path.IndexOf("GameData/"); string name = from < 0 ? "" : Path.ChangeExtension(f.path.Substring(from + 9), null);
            foreach (AudioClip c in GameDatabase.Instance.databaseAudio) if (c != null && string.Equals(c.name, name, StringComparison.OrdinalIgnoreCase)) return c;
            return null;
        }
        public static AudioClip GetAudioClip(WWW w, bool space) { return GetAudioClip(w); }
        public static AudioClip GetAudioClip(WWW w, bool space, bool stream) { return GetAudioClip(w); }
        public static AudioClip GetAudioClip(WWW w, bool space, bool stream, AudioType type) { return GetAudioClip(w); }
        public static void Dispose(WWW w) { files.Remove(w); w.Dispose(); }
    }
    // Mods pick their files by platform. Those for Linux are the closest to a browser.
    public static partial class UnityEngine_Application { public static RuntimePlatform get_platform() { return RuntimePlatform.LinuxPlayer; } }
    // Who called whom is not known in a browser. Plugins only ask to write it into the log.
    public static partial class System_Diagnostics_StackTrace { public static System.Diagnostics.StackFrame GetFrame(System.Diagnostics.StackTrace t, int n) { return new System.Diagnostics.StackFrame(); } }
    public static partial class System_Diagnostics_StackFrame { public static System.Reflection.MethodBase GetMethod(System.Diagnostics.StackFrame f) { return typeof(object).GetMethod("ToString"); } public static int GetFileLineNumber(System.Diagnostics.StackFrame f) { return 0; } public static string GetFileName(System.Diagnostics.StackFrame f) { return ""; } }
    // The version written into a file: here the one of the running plugin.
    public static partial class System_Diagnostics_FileVersionInfo
    {
        static readonly List<KeyValuePair<object, AssemblyLoader.LoadedAssembly>> known = new List<KeyValuePair<object, AssemblyLoader.LoadedAssembly>>();
        public static System.Diagnostics.FileVersionInfo GetVersionInfo(string path)
        {
            object info = System.Runtime.Serialization.FormatterServices.GetUninitializedObject(typeof(System.Diagnostics.FileVersionInfo));
            foreach (AssemblyLoader.LoadedAssembly l in AssemblyLoader.loadedAssemblies) if (l.path == path) known.Add(new KeyValuePair<object, AssemblyLoader.LoadedAssembly>(info, l));
            return (System.Diagnostics.FileVersionInfo)info;
        }
        static Version Of(object info) { foreach (KeyValuePair<object, AssemblyLoader.LoadedAssembly> k in known) if (ReferenceEquals(k.Key, info)) return k.Value.assembly.GetName().Version; return new Version(0, 0, 0, 0); }
        public static string get_FileVersion(System.Diagnostics.FileVersionInfo f) { return Of(f).ToString(); }
        public static string get_ProductVersion(System.Diagnostics.FileVersionInfo f) { return Of(f).ToString(); }
        public static int get_FileMajorPart(System.Diagnostics.FileVersionInfo f) { return Of(f).Major; }
        public static int get_FileMinorPart(System.Diagnostics.FileVersionInfo f) { return Of(f).Minor; }
        public static int get_FileBuildPart(System.Diagnostics.FileVersionInfo f) { return Of(f).Build; }
        public static int get_ProductMajorPart(System.Diagnostics.FileVersionInfo f) { return Of(f).Major; }
        public static string get_ProductName(System.Diagnostics.FileVersionInfo f) { return ""; }
        public static string get_LegalCopyright(System.Diagnostics.FileVersionInfo f) { return ""; }
    }
    public static partial class System_Reflection_Assembly
    {
        // Plugins look for their pictures and settings next to their own file.
        public static string get_Location(System.Reflection.Assembly a)
        {
            foreach (AssemblyLoader.LoadedAssembly l in AssemblyLoader.loadedAssemblies) if (ReferenceEquals(l.assembly, a)) return l.path;
            return "";
        }
        public static string get_CodeBase(System.Reflection.Assembly a) { string s = get_Location(a); return s == "" ? s : "file://" + s; }
    }
}

namespace Extra
{
    public static partial class System_Linq_Enumerable
    {
        static Exception None() { return new InvalidOperationException("Sequence contains no elements"); }
        static Exception Many() { return new InvalidOperationException("Sequence contains more than one element"); }
        public static IEnumerable<T> AsEnumerable<T>(IEnumerable<T> s) { return s; }
        public static IEnumerable<T> Empty<T>() { return new T[0]; }
        public static IEnumerable<T> Repeat<T>(T x, int n) { T[] a = new T[n]; for (int i = 0; i < n; i++) a[i] = x; return a; }
        public static IEnumerable<int> Range(int from, int n) { int[] a = new int[n]; for (int i = 0; i < n; i++) a[i] = from + i; return a; }
        public static T Single<T>(IEnumerable<T> s) { bool any = false; T r = default(T); foreach (T x in s) { if (any) throw Many(); any = true; r = x; } if (!any) throw None(); return r; }
        public static T Single<T>(IEnumerable<T> s, Func<T, bool> f) { bool any = false; T r = default(T); foreach (T x in s) if (f(x)) { if (any) throw Many(); any = true; r = x; } if (!any) throw None(); return r; }
        public static T SingleOrDefault<T>(IEnumerable<T> s) { bool any = false; T r = default(T); foreach (T x in s) { if (any) throw Many(); any = true; r = x; } return r; }
        public static T SingleOrDefault<T>(IEnumerable<T> s, Func<T, bool> f) { bool any = false; T r = default(T); foreach (T x in s) if (f(x)) { if (any) throw Many(); any = true; r = x; } return r; }
        public static T First<T>(IEnumerable<T> s) { foreach (T x in s) return x; throw None(); }
        public static T First<T>(IEnumerable<T> s, Func<T, bool> f) { foreach (T x in s) if (f(x)) return x; throw None(); }
        public static T FirstOrDefault<T>(IEnumerable<T> s) { foreach (T x in s) return x; return default(T); }
        public static T FirstOrDefault<T>(IEnumerable<T> s, Func<T, bool> f) { foreach (T x in s) if (f(x)) return x; return default(T); }
        public static T Last<T>(IEnumerable<T> s) { bool any = false; T r = default(T); foreach (T x in s) { any = true; r = x; } if (!any) throw None(); return r; }
        public static T Last<T>(IEnumerable<T> s, Func<T, bool> f) { bool any = false; T r = default(T); foreach (T x in s) if (f(x)) { any = true; r = x; } if (!any) throw None(); return r; }
        public static T LastOrDefault<T>(IEnumerable<T> s) { T r = default(T); foreach (T x in s) r = x; return r; }
        public static T LastOrDefault<T>(IEnumerable<T> s, Func<T, bool> f) { T r = default(T); foreach (T x in s) if (f(x)) r = x; return r; }
        public static T ElementAt<T>(IEnumerable<T> s, int i) { foreach (T x in s) if (i-- == 0) return x; throw new ArgumentOutOfRangeException("index"); }
        public static T ElementAtOrDefault<T>(IEnumerable<T> s, int i) { foreach (T x in s) if (i-- == 0) return x; return default(T); }
        public static IEnumerable<T> DefaultIfEmpty<T>(IEnumerable<T> s) { return DefaultIfEmpty(s, default(T)); }
        public static IEnumerable<T> DefaultIfEmpty<T>(IEnumerable<T> s, T other) { List<T> l = new List<T>(s); if (l.Count == 0) l.Add(other); return l; }
        public static IEnumerable<T> Union<T>(IEnumerable<T> a, IEnumerable<T> b) { HashSet<T> seen = new HashSet<T>(); foreach (T x in a) if (seen.Add(x)) yield return x; foreach (T x in b) if (seen.Add(x)) yield return x; }
        public static IEnumerable<T> Except<T>(IEnumerable<T> a, IEnumerable<T> b) { HashSet<T> seen = new HashSet<T>(b); foreach (T x in a) if (seen.Add(x)) yield return x; }
        public static IEnumerable<T> Intersect<T>(IEnumerable<T> a, IEnumerable<T> b) { HashSet<T> left = new HashSet<T>(b); foreach (T x in a) if (left.Remove(x)) yield return x; }
        public static IEnumerable<T> Reverse<T>(IEnumerable<T> s) { List<T> l = new List<T>(s); l.Reverse(); return l; }
        public static IEnumerable<T> Where<T>(IEnumerable<T> s, Func<T, int, bool> f) { int i = 0; foreach (T x in s) if (f(x, i++)) yield return x; }
        public static IEnumerable<R> SelectMany<T, R>(IEnumerable<T> s, Func<T, int, IEnumerable<R>> f) { int i = 0; foreach (T x in s) foreach (R y in f(x, i++)) yield return y; }
        public static IEnumerable<R> SelectMany<T, C, R>(IEnumerable<T> s, Func<T, IEnumerable<C>> f, Func<T, C, R> g) { foreach (T x in s) foreach (C y in f(x)) yield return g(x, y); }
        public static IEnumerable<R> Zip<A, B, R>(IEnumerable<A> a, IEnumerable<B> b, Func<A, B, R> f) { using (IEnumerator<A> x = a.GetEnumerator()) using (IEnumerator<B> y = b.GetEnumerator()) while (x.MoveNext() && y.MoveNext()) yield return f(x.Current, y.Current); }
        public static bool SequenceEqual<T>(IEnumerable<T> a, IEnumerable<T> b) { EqualityComparer<T> c = EqualityComparer<T>.Default; using (IEnumerator<T> x = a.GetEnumerator()) using (IEnumerator<T> y = b.GetEnumerator()) { while (x.MoveNext()) if (!y.MoveNext() || !c.Equals(x.Current, y.Current)) return false; return !y.MoveNext(); } }
        public static T Aggregate<T>(IEnumerable<T> s, Func<T, T, T> f) { bool any = false; T r = default(T); foreach (T x in s) { r = any ? f(r, x) : x; any = true; } if (!any) throw None(); return r; }
        public static A Aggregate<T, A>(IEnumerable<T> s, A a, Func<A, T, A> f) { foreach (T x in s) a = f(a, x); return a; }
        public static R Aggregate<T, A, R>(IEnumerable<T> s, A a, Func<A, T, A> f, Func<A, R> g) { foreach (T x in s) a = f(a, x); return g(a); }
        public static int Count<T>(IEnumerable<T> s) { int n = 0; foreach (T x in s) n++; return n; }
        public static int Count<T>(IEnumerable<T> s, Func<T, bool> f) { int n = 0; foreach (T x in s) if (f(x)) n++; return n; }
        public static Dictionary<K, T> ToDictionary<T, K>(IEnumerable<T> s, Func<T, K> f) { Dictionary<K, T> d = new Dictionary<K, T>(); foreach (T x in s) d.Add(f(x), x); return d; }
        public static Dictionary<K, V> ToDictionary<T, K, V>(IEnumerable<T> s, Func<T, K> f, Func<T, V> g) { Dictionary<K, V> d = new Dictionary<K, V>(); foreach (T x in s) d.Add(f(x), g(x)); return d; }
        static R Best<T, R>(IEnumerable<T> s, Func<T, R> f, int side) { Comparer<R> c = Comparer<R>.Default; bool any = false; R r = default(R); foreach (T x in s) { R y = f(x); if (!any || c.Compare(y, r) * side > 0) { r = y; any = true; } } if (!any && default(R) != null) throw None(); return r; }
        static R Best<R>(IEnumerable<R> s, int side) { Comparer<R> c = Comparer<R>.Default; bool any = false; R r = default(R); foreach (R y in s) if (!any || c.Compare(y, r) * side > 0) { r = y; any = true; } if (!any && default(R) != null) throw None(); return r; }
        public static R Min<T, R>(IEnumerable<T> s, Func<T, R> f) { return Best(s, f, -1); }
        public static R Max<T, R>(IEnumerable<T> s, Func<T, R> f) { return Best(s, f, 1); }
        public static T Min<T>(IEnumerable<T> s) { return Best(s, -1); }
        public static T Max<T>(IEnumerable<T> s) { return Best(s, 1); }
        public static int Min<T>(IEnumerable<T> s, Func<T, int> f) { return Best(s, f, -1); }
        public static int Max<T>(IEnumerable<T> s, Func<T, int> f) { return Best(s, f, 1); }
        public static long Min<T>(IEnumerable<T> s, Func<T, long> f) { return Best(s, f, -1); }
        public static long Max<T>(IEnumerable<T> s, Func<T, long> f) { return Best(s, f, 1); }
        public static float Min<T>(IEnumerable<T> s, Func<T, float> f) { return Best(s, f, -1); }
        public static float Max<T>(IEnumerable<T> s, Func<T, float> f) { return Best(s, f, 1); }
        public static double Min<T>(IEnumerable<T> s, Func<T, double> f) { return Best(s, f, -1); }
        public static double Max<T>(IEnumerable<T> s, Func<T, double> f) { return Best(s, f, 1); }
        public static int Min(IEnumerable<int> s) { return Best(s, -1); }
        public static int Max(IEnumerable<int> s) { return Best(s, 1); }
        public static float Min(IEnumerable<float> s) { return Best(s, -1); }
        public static float Max(IEnumerable<float> s) { return Best(s, 1); }
        public static double Min(IEnumerable<double> s) { return Best(s, -1); }
        public static double Max(IEnumerable<double> s) { return Best(s, 1); }
        public static int Sum(IEnumerable<int> s) { int r = 0; foreach (int x in s) r += x; return r; }
        public static long Sum(IEnumerable<long> s) { long r = 0; foreach (long x in s) r += x; return r; }
        public static float Sum(IEnumerable<float> s) { double r = 0; foreach (float x in s) r += x; return (float)r; }
        public static double Sum(IEnumerable<double> s) { double r = 0; foreach (double x in s) r += x; return r; }
        public static int Sum<T>(IEnumerable<T> s, Func<T, int> f) { int r = 0; foreach (T x in s) r += f(x); return r; }
        public static long Sum<T>(IEnumerable<T> s, Func<T, long> f) { long r = 0; foreach (T x in s) r += f(x); return r; }
        public static float Sum<T>(IEnumerable<T> s, Func<T, float> f) { double r = 0; foreach (T x in s) r += f(x); return (float)r; }
        public static double Sum<T>(IEnumerable<T> s, Func<T, double> f) { double r = 0; foreach (T x in s) r += f(x); return r; }
        public static double Average(IEnumerable<int> s) { double r = 0; int n = 0; foreach (int x in s) { r += x; n++; } if (n == 0) throw None(); return r / n; }
        public static float Average(IEnumerable<float> s) { double r = 0; int n = 0; foreach (float x in s) { r += x; n++; } if (n == 0) throw None(); return (float)(r / n); }
        public static double Average(IEnumerable<double> s) { double r = 0; int n = 0; foreach (double x in s) { r += x; n++; } if (n == 0) throw None(); return r / n; }
        public static double Average<T>(IEnumerable<T> s, Func<T, int> f) { double r = 0; int n = 0; foreach (T x in s) { r += f(x); n++; } if (n == 0) throw None(); return r / n; }
        public static float Average<T>(IEnumerable<T> s, Func<T, float> f) { double r = 0; int n = 0; foreach (T x in s) { r += f(x); n++; } if (n == 0) throw None(); return (float)(r / n); }
        public static double Average<T>(IEnumerable<T> s, Func<T, double> f) { double r = 0; int n = 0; foreach (T x in s) { r += f(x); n++; } if (n == 0) throw None(); return r / n; }
    }

    public static partial class System_Collections_Generic_List_1
    {
        public static bool TrueForAll<T>(List<T> l, Predicate<T> f) { for (int i = 0; i < l.Count; i++) if (!f(l[i])) return false; return true; }
        public static int FindLastIndex<T>(List<T> l, Predicate<T> f) { for (int i = l.Count - 1; i >= 0; i--) if (f(l[i])) return i; return -1; }
        public static T FindLast<T>(List<T> l, Predicate<T> f) { for (int i = l.Count - 1; i >= 0; i--) if (f(l[i])) return l[i]; return default(T); }
        public static int BinarySearch<T>(List<T> l, T x) { return BinarySearch(l, x, Comparer<T>.Default); }
        public static int BinarySearch<T>(List<T> l, T x, IComparer<T> c) { int a = 0, b = l.Count - 1; while (a <= b) { int m = (a + b) >> 1, d = c.Compare(l[m], x); if (d == 0) return m; if (d < 0) a = m + 1; else b = m - 1; } return ~a; }
    }
    public static partial class System_Collections_Generic_Queue_1
    {
        public static bool Contains<T>(Queue<T> q, T x) { EqualityComparer<T> c = EqualityComparer<T>.Default; foreach (T y in (IEnumerable<T>)q) if (c.Equals(x, y)) return true; return false; }
        public static Queue<T>.Enumerator GetEnumerator<T>(Queue<T> q) { return (Queue<T>.Enumerator)((IEnumerable<T>)q).GetEnumerator(); }
        public static Queue<T> New<T>(int room) { return new Queue<T>(); }
        public static T[] ToArray<T>(Queue<T> q) { return new List<T>((IEnumerable<T>)q).ToArray(); }
    }
    public static partial class System_Collections_Generic_SortedDictionary_2_ValueCollection { public static SortedDictionary<K, V>.ValueCollection.Enumerator GetEnumerator<K, V>(SortedDictionary<K, V>.ValueCollection v) { return (SortedDictionary<K, V>.ValueCollection.Enumerator)((IEnumerable<V>)v).GetEnumerator(); } }
    public static partial class System_Collections_Generic_HashSet_1
    {
        public static void ExceptWith<T>(HashSet<T> s, IEnumerable<T> other) { foreach (T x in new List<T>(other)) s.Remove(x); }
        public static void IntersectWith<T>(HashSet<T> s, IEnumerable<T> other) { HashSet<T> o = new HashSet<T>(other); s.RemoveWhere(x => !o.Contains(x)); }
        public static bool SetEquals<T>(HashSet<T> s, IEnumerable<T> other) { HashSet<T> o = new HashSet<T>(other); if (o.Count != s.Count) return false; foreach (T x in o) if (!s.Contains(x)) return false; return true; }
        public static bool IsSupersetOf<T>(HashSet<T> s, IEnumerable<T> other) { foreach (T x in other) if (!s.Contains(x)) return false; return true; }
    }
    public static partial class System_Collections_Generic_LinkedList_1
    {
        public static LinkedListNode<T> AddAfter<T>(LinkedList<T> l, LinkedListNode<T> node, T x)
        {
            // Only adding at the end is left, so what comes behind it has to be moved.
            List<T> rest = new List<T>(); while (l.Last != node) { rest.Insert(0, l.Last.Value); l.Remove(l.Last); }
            LinkedListNode<T> made = l.AddLast(x); foreach (T y in rest) l.AddLast(y); return made;
        }
        public static void AddFirst<T>(LinkedList<T> l, LinkedListNode<T> node)
        {
            // Nodes can only be added at the end, so the others go behind it one by one.
            int n = l.Count; l.AddLast(node); while (n-- > 0) { LinkedListNode<T> first = l.First; l.Remove(first); l.AddLast(first); }
        }
        public static void RemoveLast<T>(LinkedList<T> l) { l.Remove(l.Last); }
    }
    public static partial class System_Collections_IDictionary { public static ICollection get_Keys(IDictionary d) { ArrayList keys = new ArrayList(); foreach (DictionaryEntry e in d) keys.Add(e.Key); return keys; } }

    public static partial class System_DateTime
    {
        public static DateTime Parse(string s) { return DateTime.Parse(s, null); }
        public static DateTime ParseExact(string s, string f, IFormatProvider p) { return DateTime.ParseExact(s, f, p, DateTimeStyles.None); }
        public static bool TryParse(string s, out DateTime d) { return DateTime.TryParse(s, null, DateTimeStyles.None, out d); }
        public static DateTime get_Today() { return DateTime.Now.Date; }
        public static DateTime get_UtcNow() { return DateTime.Now.ToUniversalTime(); }
        public static DateTime AddHours(ref DateTime d, double n) { return d.AddSeconds(n * 3600); }
        public static DateTime AddMinutes(ref DateTime d, double n) { return d.AddSeconds(n * 60); }
    }
    public static partial class System_Collections_Generic_SortedList_2 { public static SortedList<K, V> New<K, V>(int room) { return new SortedList<K, V>(); } }
    public static partial class System_Guid { public static bool TryParse(string s, out Guid g) { try { g = new Guid(s); return true; } catch (Exception) { g = new Guid(); return false; } } }
    public static partial class System_Diagnostics_StackTrace { public static System.Diagnostics.StackTrace New(int skip) { return new System.Diagnostics.StackTrace(); } public static System.Diagnostics.StackTrace New(bool files) { return new System.Diagnostics.StackTrace(); } public static int get_FrameCount(System.Diagnostics.StackTrace t) { return 3; } public static System.Diagnostics.StackFrame[] GetFrames(System.Diagnostics.StackTrace t) { return new[] { new System.Diagnostics.StackFrame(), new System.Diagnostics.StackFrame(), new System.Diagnostics.StackFrame() }; } }
    public static partial class System_TimeSpan { public static TimeSpan Duration(ref TimeSpan t) { return new TimeSpan(t.Ticks < 0 ? -t.Ticks : t.Ticks); } public static int get_Days(ref TimeSpan t) { return (int)(t.Ticks / 864000000000L); } }
    public static partial class System_Math { public static double Tanh(double x) { if (x > 20) return 1; if (x < -20) return -1; double a = Math.Exp(x), b = Math.Exp(-x); return (a - b) / (a + b); } }
    public static partial class System_Nullable_1 { public static T GetValueOrDefault<T>(ref T? v, T other) where T : struct { return v.HasValue ? v.Value : other; } }
    public static partial class System_String
    {
        public static bool StartsWith(string s, string t, bool anyCase, CultureInfo c) { return s.Length >= t.Length && string.Compare(s.Substring(0, t.Length), t, anyCase) == 0; }
        public static bool EndsWith(string s, string t, bool anyCase, CultureInfo c) { return s.Length >= t.Length && string.Compare(s.Substring(s.Length - t.Length), t, anyCase) == 0; }
        public static string[] Split(string s, char[] by, int max, StringSplitOptions o) { List<string> l = new List<string>(s.Split(by, o)); while (l.Count > max && max > 0) { l[max - 1] += by[0] + l[max]; l.RemoveAt(max); } return l.ToArray(); }
    }
    public static partial class System_IO_Path
    {
        public static bool HasExtension(string p) { return Path.GetExtension(p).Length > 0; }
        public static string GetTempFileName() { string p = Path.Combine(Path.GetTempPath(), Path.GetRandomFileName()); File.WriteAllText(p, ""); return p; }
        public static string Combine(string a, string b, string c, string d) { return Path.Combine(Path.Combine(a, b), Path.Combine(c, d)); }
    }
    public static partial class System_IO_Directory
    {
        static string[] Both(string[] a, string[] b) { List<string> l = new List<string>(a); l.AddRange(b); return l.ToArray(); }
        public static string[] GetDirectories(string p, string pattern) { return Directory.GetDirectories(p, pattern, SearchOption.TopDirectoryOnly); }
        public static string[] GetFileSystemEntries(string p) { return Both(Directory.GetDirectories(p), Directory.GetFiles(p)); }
        public static string[] GetFileSystemEntries(string p, string pattern) { return Both(Directory.GetDirectories(p, pattern, SearchOption.TopDirectoryOnly), Directory.GetFiles(p, pattern)); }
        public static DateTime GetLastWriteTime(string p) { return File.GetLastWriteTime(p); }
        public static void Move(string a, string b) { Directory.CreateDirectory(b); foreach (string f in Directory.GetFiles(a)) File.Move(f, Path.Combine(b, Path.GetFileName(f))); foreach (string d in Directory.GetDirectories(a)) Move(d, Path.Combine(b, Path.GetFileName(d))); Directory.Delete(a); }
    }
    public static partial class System_IO_Stream { public static void CopyTo(Stream a, Stream b) { byte[] piece = new byte[16384]; int n; while ((n = a.Read(piece, 0, piece.Length)) > 0) b.Write(piece, 0, n); } }
    public static partial class System_Reflection_AssemblyTitleAttribute { public static string get_Title(System.Reflection.AssemblyTitleAttribute a) { return ""; } }
    public static partial class System_Reflection_Assembly { public static Type GetType(System.Reflection.Assembly a, string name, bool strict) { Type t = a.GetType(name); if (t == null && strict) throw new TypeLoadException("no " + name); return t; } }
    public static partial class System_Text_StringBuilder { public static System.Text.StringBuilder Append(System.Text.StringBuilder b, bool v) { return b.Append(v.ToString()); } public static System.Text.StringBuilder Append(System.Text.StringBuilder b, float v) { return b.Append(v.ToString()); } public static System.Text.StringBuilder Append(System.Text.StringBuilder b, double v) { return b.Append(v.ToString()); } }
    public static partial class System_Text_RegularExpressions_Regex { public static System.Text.RegularExpressions.Match Match(string s, string p) { return new System.Text.RegularExpressions.Regex(p).Match(s); } public static bool IsMatch(string s, string p) { return new System.Text.RegularExpressions.Regex(p).IsMatch(s); } public static string Replace(string s, string p, string by) { return new System.Text.RegularExpressions.Regex(p).Replace(s, by); } }
    public static partial class System_Security_Cryptography_HashAlgorithm { public static byte[] ComputeHash(System.Security.Cryptography.HashAlgorithm h, Stream s) { MemoryStream all = new MemoryStream(); System_IO_Stream.CopyTo(s, all); return h.ComputeHash(all.ToArray()); } }
    public static partial class System_Uri { public static string EscapeUriString(string s) { return s.Replace("%", "%25").Replace(" ", "%20").Replace("\"", "%22").Replace("<", "%3C").Replace(">", "%3E"); } }

    // --- Unity: sums
    public static partial class UnityEngine_Vector3
    {
        public static Vector3 LerpUnclamped(Vector3 a, Vector3 b, float t) { return a + (b - a) * t; }
        public static void Set(ref Vector3 v, float x, float y, float z) { v.x = x; v.y = y; v.z = z; }
    }
    public static partial class UnityEngine_Vector4
    {
        public static void Set(ref Vector4 v, float x, float y, float z, float w) { v.x = x; v.y = y; v.z = z; v.w = w; }
        public static Vector4 MoveTowards(Vector4 a, Vector4 b, float most) { float x = b.x - a.x, y = b.y - a.y, z = b.z - a.z, w = b.w - a.w, d = (float)Math.Sqrt(x * x + y * y + z * z + w * w); if (d <= most || d == 0) return b; most /= d; return new Vector4(a.x + x * most, a.y + y * most, a.z + z * most, a.w + w * most); }
    }
    public static partial class UnityEngine_Vector2
    {
        public static Vector2 Min(Vector2 a, Vector2 b) { return new Vector2(Math.Min(a.x, b.x), Math.Min(a.y, b.y)); }
        public static Vector2 Max(Vector2 a, Vector2 b) { return new Vector2(Math.Max(a.x, b.x), Math.Max(a.y, b.y)); }
        public static float Angle(Vector2 a, Vector2 b) { double l = Math.Sqrt((double)(a.x * a.x + a.y * a.y) * (b.x * b.x + b.y * b.y)); if (l < 1e-15) return 0; return (float)(Math.Acos(Math.Max(-1, Math.Min(1, (a.x * b.x + a.y * b.y) / l))) * 180 / Math.PI); }
    }
    public static partial class UnityEngine_Mathf
    {
        public static float Min(float[] a) { if (a.Length == 0) return 0; float m = a[0]; foreach (float x in a) if (x < m) m = x; return m; }
        public static int Min(int[] a) { if (a.Length == 0) return 0; int m = a[0]; foreach (int x in a) if (x < m) m = x; return m; }
        public static float Max(float[] a) { if (a.Length == 0) return 0; float m = a[0]; foreach (float x in a) if (x > m) m = x; return m; }
        public static int Max(int[] a) { if (a.Length == 0) return 0; int m = a[0]; foreach (int x in a) if (x > m) m = x; return m; }
        public static float LerpUnclamped(float a, float b, float t) { return a + (b - a) * t; }
    }
    public static partial class UnityEngine_Quaternion { public static Quaternion get_normalized(ref Quaternion q) { float l = (float)Math.Sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w); Quaternion r = q; if (l > 0) { r.x /= l; r.y /= l; r.z /= l; r.w /= l; } return r; } }
    public static partial class UnityEngine_Color { public static void set_Item(ref Color c, int i, float v) { if (i == 0) c.r = v; else if (i == 1) c.g = v; else if (i == 2) c.b = v; else c.a = v; } public static float get_Item(ref Color c, int i) { return i == 0 ? c.r : i == 1 ? c.g : i == 2 ? c.b : c.a; } }
    public static partial class UnityEngine_Rect { public static void set_size(ref Rect r, Vector2 s) { r.width = s.x; r.height = s.y; } public static void set_position(ref Rect r, Vector2 p) { r.x = p.x; r.y = p.y; } }
    public static partial class UnityEngine_Plane
    {
        public static Plane New(Vector3 a, Vector3 b, Vector3 c) { Vector3 n = Vector3.Cross(b - a, c - a); float l = n.magnitude; return new Plane(l > 0 ? n * (1 / l) : n, a); }
        public static float get_distance(ref Plane p) { return Distance(ref p); }
        public static void set_distance(ref Plane p, float d) { p = new Plane(p.normal, p.normal * -d); }
        public static void set_normal(ref Plane p, Vector3 n) { p = new Plane(n, n * -Distance(ref p)); }
        static float Distance(ref Plane p) { Ray r = new Ray(Vector3.zero, p.normal); float d; p.Raycast(r, out d); return -d; } // from the middle of the world along its own direction
        public static float GetDistanceToPoint(ref Plane p, Vector3 v) { return Vector3.Dot(p.normal, v) + Distance(ref p); }
        public static bool GetSide(ref Plane p, Vector3 v) { return GetDistanceToPoint(ref p, v) > 0; }
        public static Vector3 ClosestPointOnPlane(ref Plane p, Vector3 v) { return v - p.normal * GetDistanceToPoint(ref p, v); }
    }
    public static partial class UnityEngine_Matrix4x4
    {
        static Matrix4x4 Of(float a, float b, float c, float d) { return new Matrix4x4(new Vector4(a, 0, 0, 0), new Vector4(0, b, 0, 0), new Vector4(0, 0, c, 0), new Vector4(0, 0, 0, d)); }
        static float Part(Vector4 v, int i) { return i == 0 ? v.x : i == 1 ? v.y : i == 2 ? v.z : v.w; }
        public static Matrix4x4 Scale(Vector3 v) { return Of(v.x, v.y, v.z, 1); }
        public static Matrix4x4 Translate(Vector3 v) { Matrix4x4 m = Of(1, 1, 1, 1); m.SetColumn(3, new Vector4(v.x, v.y, v.z, 1)); return m; }
        public static float get_Item(ref Matrix4x4 m, int i) { return Part(m.GetColumn(i >> 2), i & 3); }
        public static float get_Item(ref Matrix4x4 m, int row, int column) { return Part(m.GetColumn(column), row); }
        public static Matrix4x4 get_transpose(ref Matrix4x4 m) { return new Matrix4x4(m.GetRow(0), m.GetRow(1), m.GetRow(2), m.GetRow(3)); }
        public static Matrix4x4 Perspective(float fov, float aspect, float near, float far) { float f = (float)(1 / Math.Tan(fov * Math.PI / 360)); return new Matrix4x4(new Vector4(f / aspect, 0, 0, 0), new Vector4(0, f, 0, 0), new Vector4(0, 0, (far + near) / (near - far), -1), new Vector4(0, 0, 2 * far * near / (near - far), 0)); }
        public static Matrix4x4 Ortho(float l, float r, float b, float t, float near, float far) { Matrix4x4 m = Of(2 / (r - l), 2 / (t - b), -2 / (far - near), 1); m.SetColumn(3, new Vector4(-(r + l) / (r - l), -(t + b) / (t - b), -(far + near) / (far - near), 1)); return m; }
    }

    // --- Unity: objects in the world
    public static partial class UnityEngine_Physics
    {
        public static bool Linecast(Vector3 a, Vector3 b) { Vector3 d = b - a; return Physics.Raycast(a, d, d.magnitude); }
        public static bool Linecast(Vector3 a, Vector3 b, int layers) { Vector3 d = b - a; return Physics.Raycast(a, d, d.magnitude, layers); }
        public static bool Linecast(Vector3 a, Vector3 b, out RaycastHit hit) { Vector3 d = b - a; return Physics.Raycast(a, d, out hit, d.magnitude); }
        public static bool Linecast(Vector3 a, Vector3 b, out RaycastHit hit, int layers) { Vector3 d = b - a; return Physics.Raycast(a, d, out hit, d.magnitude, layers); }
        public static bool SphereCast(Ray r, float size, out RaycastHit hit, float far, int layers) { return Physics.SphereCast(r.origin, size, r.direction, out hit, far, layers); }
        public static bool SphereCast(Ray r, float size, out RaycastHit hit, float far) { return Physics.SphereCast(r.origin, size, r.direction, out hit, far, -5); }
        public static bool SphereCast(Ray r, float size, float far, int layers) { RaycastHit hit; return Physics.SphereCast(r.origin, size, r.direction, out hit, far, layers); }
        public static bool CheckSphere(Vector3 p, float size, int layers) { return Physics.OverlapSphere(p, size, layers).Length > 0; }
        public static int OverlapSphereNonAlloc(Vector3 p, float size, Collider[] list, int layers) { Collider[] all = Physics.OverlapSphere(p, size, layers); int n = Math.Min(all.Length, list.Length); for (int i = 0; i < n; i++) list[i] = all[i]; return n; }
        public static Collider[] OverlapBox(Vector3 p, Vector3 half, Quaternion q, int layers, QueryTriggerInteraction t) { return Physics.OverlapSphere(p, half.magnitude, layers, t); }
        // Boxes and capsules are felt with a ball of about their size.
        public static bool BoxCast(Vector3 p, Vector3 half, Vector3 d, out RaycastHit hit, Quaternion q, float far, int layers, QueryTriggerInteraction t) { return Physics.SphereCast(p, Math.Min(half.x, Math.Min(half.y, half.z)), d, out hit, far, layers); }
        public static bool CapsuleCast(Vector3 a, Vector3 b, float size, Vector3 d, out RaycastHit hit, float far, int layers, QueryTriggerInteraction t) { return Physics.SphereCast((a + b) * 0.5f, size, d, out hit, far, layers); }
        public static Collider[] OverlapCapsule(Vector3 a, Vector3 b, float size, int layers, QueryTriggerInteraction t) { return Physics.OverlapSphere((a + b) * 0.5f, size + (b - a).magnitude / 2, layers, t); }
        public static void IgnoreLayerCollision(int a, int b, bool ignore) { }
    }
    public static partial class UnityEngine_ColorUtility { static string Two(float v) { return ((int)(Math.Max(0, Math.Min(1, v)) * 255 + 0.5f)).ToString("X2"); } public static string ToHtmlStringRGBA(Color c) { return Two(c.r) + Two(c.g) + Two(c.b) + Two(c.a); } }
    public static partial class UnityEngine_RectTransform { public static Vector3 get_anchoredPosition3D(RectTransform t) { Vector2 p = t.anchoredPosition; return new Vector3(p.x, p.y, t.localPosition.z); } }
    public static partial class UnityEngine_RectTransformUtility { public static bool RectangleContainsScreenPoint(RectTransform t, Vector2 p) { return RectangleContainsScreenPoint(t, p, null); } public static bool RectangleContainsScreenPoint(RectTransform t, Vector2 p, Camera c) { Vector2 at; if (!RectTransformUtility.ScreenPointToLocalPointInRectangle(t, p, c, out at)) return false; Rect r = t.rect; return at.x >= r.x && at.y >= r.y && at.x <= r.x + r.width && at.y <= r.y + r.height; } }
    public static partial class UnityEngine_Light { public static void set_colorTemperature(Light l, float t) { } public static void set_useColorTemperature(Light l, bool b) { } }
    public static partial class UnityEngine_GameObject { public static UnityEngine.SceneManagement.Scene get_scene(GameObject g) { return UnityEngine.SceneManagement.SceneManager.GetActiveScene(); } }
    public static partial class UnityEngine_Rigidbody
    {
        public static void AddRelativeForce(Rigidbody r, Vector3 f) { r.AddForce(r.rotation * f, ForceMode.Force); }
        public static void AddRelativeForce(Rigidbody r, Vector3 f, ForceMode m) { r.AddForce(r.rotation * f, m); }
        public static void AddRelativeTorque(Rigidbody r, Vector3 f) { r.AddTorque(r.rotation * f, ForceMode.Force); }
        public static void AddRelativeTorque(Rigidbody r, Vector3 f, ForceMode m) { r.AddTorque(r.rotation * f, m); }
        public static void set_rotation(Rigidbody r, Quaternion q) { r.MoveRotation(q); r.transform.rotation = q; }
        public static void set_collisionDetectionMode(Rigidbody r, CollisionDetectionMode m) { }
        public static void Sleep(Rigidbody r) { }
    }
    public static partial class UnityEngine_Camera
    {
        public static void CopyFrom(Camera c, Camera o)
        {
            c.transform.position = o.transform.position; c.transform.rotation = o.transform.rotation; c.nearClipPlane = o.nearClipPlane; c.farClipPlane = o.farClipPlane; c.fieldOfView = o.fieldOfView; c.depth = o.depth; c.cullingMask = o.cullingMask; c.clearFlags = o.clearFlags; c.depthTextureMode = o.depthTextureMode;
            c.orthographicSize = o.orthographicSize;
        }
        public static Ray ViewportPointToRay(Camera c, Vector3 v) { return c.ScreenPointToRay(new Vector3(v.x * c.pixelWidth, v.y * c.pixelHeight, v.z)); }
        public static Color get_backgroundColor(Camera c) { return new Color(0, 0, 0, 0); }
        public static void set_allowMSAA(Camera c, bool b) { }
        public static void set_renderingPath(Camera c, RenderingPath p) { }
    }
    public static partial class UnityEngine_LineRenderer
    {
        public static void SetPositions(LineRenderer l, Vector3[] p) { int n = Math.Min(p.Length, l.positionCount); for (int i = 0; i < n; i++) l.SetPosition(i, p[i]); }
        public static void SetWidth(LineRenderer l, float a, float b) { l.startWidth = a; l.endWidth = b; }
        public static void SetColors(LineRenderer l, Color a, Color b) { l.startColor = a; l.endColor = b; }
        public static void SetVertexCount(LineRenderer l, int n) { l.positionCount = n; }
        public static void set_widthMultiplier(LineRenderer l, float w) { l.startWidth = w; l.endWidth = w; }
        public static void set_widthCurve(LineRenderer l, AnimationCurve c) { l.startWidth = c.Evaluate(0); l.endWidth = c.Evaluate(1); }
        public static void set_colorGradient(LineRenderer l, Gradient g) { l.startColor = g.Evaluate(0); l.endColor = g.Evaluate(1); }
        public static void set_textureMode(LineRenderer l, LineTextureMode m) { }
        public static void set_alignment(LineRenderer l, LineAlignment a) { }
        public static void set_loop(LineRenderer l, bool b) { }
        public static Color get_startColor(LineRenderer l) { return new Color(1, 1, 1, 1); }
    }
    public static partial class UnityEngine_SkinnedMeshRenderer { public static void BakeMesh(SkinnedMeshRenderer r, Mesh m) { Mesh from = r.sharedMesh; if (from == null) return; m.Clear(); m.vertices = from.vertices; m.normals = from.normals; m.uv = from.uv; m.triangles = from.triangles; } }
    // The game only ever sets these, so their getters were left out of it. The values are read from where the engine keeps them.
    public static unsafe partial class UnityEngine_ConfigurableJoint
    {
        static byte* At(ConfigurableJoint j, int place) { if (j == null) throw new NullReferenceException(); return (byte*)j.m_CachedPtr + place; }
        static ConfigurableJointMotion Motion(ConfigurableJoint j, int place) { int v = *(int*)At(j, place); return v < 0 || v > 2 ? ConfigurableJointMotion.Locked : (ConfigurableJointMotion)v; }
        public static ConfigurableJointMotion get_xMotion(ConfigurableJoint j) { return Motion(j, 108); }
        public static ConfigurableJointMotion get_yMotion(ConfigurableJoint j) { return Motion(j, 112); }
        public static ConfigurableJointMotion get_zMotion(ConfigurableJoint j) { return Motion(j, 116); }
        public static ConfigurableJointMotion get_angularXMotion(ConfigurableJoint j) { return Motion(j, 120); }
        public static ConfigurableJointMotion get_angularYMotion(ConfigurableJoint j) { return Motion(j, 124); }
        public static ConfigurableJointMotion get_angularZMotion(ConfigurableJoint j) { return Motion(j, 128); }
        public static RotationDriveMode get_rotationDriveMode(ConfigurableJoint j) { return *(int*)At(j, 324) == 1 ? RotationDriveMode.Slerp : RotationDriveMode.XYAndZ; }
        public static SoftJointLimit get_angularZLimit(ConfigurableJoint j) { return *(SoftJointLimit*)At(j, 204); }
        public static Vector3 get_targetVelocity(ConfigurableJoint j) { return *(Vector3*)At(j, 360); }
    }
    public static partial class UnityEngine_AssetBundle
    {
        static readonly List<AssetBundle> loaded = new List<AssetBundle>();
        static bool forWindows; // were there any shaders a browser can't use? bundle.js leaves a mark
        public static AssetBundle Open(byte[] file)
        {
            if (file == null || file.Length < 40) return null;
            AssetBundle b = AssetBundle.LoadFromMemory(file);
            if (b != null) loaded.Add(b); if (file[16] == (byte)'y') forWindows = true;
            return b;
        }
        // "Later" is now: the file is opened at once, and who waits for it finds it ready.
        public static readonly Dictionary<AsyncOperation, AssetBundle> asked = new Dictionary<AsyncOperation, AssetBundle>();
        public static AssetBundleCreateRequest LoadFromFileAsync(string path) { return Later(LoadFromFile(path)); }
        public static AssetBundleCreateRequest LoadFromMemoryAsync(byte[] file) { return Later(Open(file)); }
        static AssetBundleCreateRequest Later(AssetBundle b) { AssetBundleCreateRequest r = (AssetBundleCreateRequest)System.Runtime.Serialization.FormatterServices.GetUninitializedObject(typeof(AssetBundleCreateRequest)); asked[r] = b; return r; }
        public static AssetBundleRequest LoadAllAssetsAsync(AssetBundle b) { return b.LoadAllAssetsAsync(typeof(UnityEngine.Object)); }
        public static AssetBundleRequest LoadAllAssetsAsync<T>(AssetBundle b) { return b.LoadAllAssetsAsync(typeof(T)); }
        // Gives what was just loaded the game's own shaders, where its own don't work here.
        public static void Repair()
        {
            if (!forWindows) return;
            Dictionary<string, Shader> good = null;
            foreach (UnityEngine.Object o in Resources.FindObjectsOfTypeAll(typeof(Material)))
            {
                Material m = (Material)o; Shader s = m.shader, other = null; if (s == null || s.isSupported) continue;
                if (good == null) { good = new Dictionary<string, Shader>(); foreach (UnityEngine.Object x in Resources.FindObjectsOfTypeAll(typeof(Shader))) if (((Shader)x).isSupported) good[((Shader)x).name] = (Shader)x; }
                string n = s.name; if (n.StartsWith("Hidden/")) continue;
                if (!good.TryGetValue(n, out other) && !good.TryGetValue("Legacy Shaders/" + n, out other))
                    good.TryGetValue(n.Contains("Smoke") || n.Contains("Particle") ? "KSP/Particles/Alpha Blended" : n.Contains("Self-Illumin") ? "KSP/Emissive/Diffuse" : n.StartsWith("TextMeshPro") ? "TextMeshPro/Mobile/Distance Field" : n.StartsWith("Unlit/") ? "KSP/Unlit" : "KSP/Diffuse", out other);
                if (other != null) m.shader = other;
            }
        }
        public static IEnumerable<AssetBundle> GetAllLoadedAssetBundles() { loaded.RemoveAll(b => b == null); return loaded.ToArray(); }
        // The files are repacked for the browser before the game starts, see bundle.js.
        public static AssetBundle LoadFromFile(string path) { return File.Exists(path) ? Open(File.ReadAllBytes(path)) : null; }
        static List<UnityEngine.Object> All(AssetBundle b, Type t)
        {
            List<UnityEngine.Object> all = new List<UnityEngine.Object>();
            foreach (string name in b.GetAllAssetNames()) { UnityEngine.Object o = b.LoadAsset(name, t); if (o != null) all.Add(o); }
            Repair(); return all;
        }
        public static UnityEngine.Object[] LoadAllAssets(AssetBundle b) { return All(b, typeof(UnityEngine.Object)).ToArray(); }
        public static UnityEngine.Object[] LoadAllAssets(AssetBundle b, Type t) { return All(b, t).ToArray(); }
        public static T[] LoadAllAssets<T>(AssetBundle b) where T : UnityEngine.Object
        {
            List<UnityEngine.Object> all = All(b, typeof(T)); T[] r = new T[all.Count];
            for (int i = 0; i < r.Length; i++) r[i] = (T)all[i];
            return r;
        }
        public static T[] LoadAssetWithSubAssets<T>(AssetBundle b, string name) where T : UnityEngine.Object { T o = (T)b.LoadAsset(name, typeof(T)); Repair(); return o == null ? new T[0] : new T[] { o }; }
    }
    public static partial class UnityEngine_Bounds { public static void Expand(ref Bounds b, float by) { b.size = b.size + new Vector3(by, by, by); } }
    public static partial class UnityEngine_Transform { public static void Translate(Transform t, Vector3 v, Transform to) { t.position += to == null ? v : to.rotation * v; }
        public static void Translate(Transform t, float x, float y, float z, Space s) { Vector3 v = new Vector3(x, y, z); t.position += s == Space.Self ? t.rotation * v : v; } }
    public static partial class UnityEngine_Renderer
    {
        public static void set_lightProbeUsage(Renderer r, UnityEngine.Rendering.LightProbeUsage u) { }
        public static void set_forceRenderingOff(Renderer r, bool off) { r.enabled = !off; }
        public static bool get_forceRenderingOff(Renderer r) { return !r.enabled; }
        public static bool get_receiveShadows(Renderer r) { return true; }
        public static void GetSharedMaterials(Renderer r, List<Material> l) { l.Clear(); l.AddRange(r.sharedMaterials); }
    }
    public static partial class UnityEngine_Mesh
    {
        public static bool get_isReadable(Mesh m) { return true; }
        public static void GetVertices(Mesh m, List<Vector3> l) { l.Clear(); l.AddRange(m.vertices); }
        public static void SetColors(Mesh m, List<Color> c) { m.colors = c.ToArray(); }
        public static void SetTriangles(Mesh m, List<int> t, int part, bool bounds) { m.SetTriangles(t.ToArray(), part); }
        public static void UploadMeshData(Mesh m, bool b) { }
        public static void RecalculateTangents(Mesh mesh)
        {
            Vector3[] v = mesh.vertices, n = mesh.normals; Vector2[] uv = mesh.uv; if (uv.Length != v.Length || n.Length != v.Length) return;
            Vector3[] right = new Vector3[v.Length], up = new Vector3[v.Length]; int[] t = mesh.triangles;
            for (int i = 0; i + 2 < t.Length; i += 3)
            {
                int a = t[i], b = t[i + 1], c = t[i + 2]; Vector3 p = v[b] - v[a], q = v[c] - v[a]; float s1 = uv[b].x - uv[a].x, s2 = uv[c].x - uv[a].x, t1 = uv[b].y - uv[a].y, t2 = uv[c].y - uv[a].y, d = s1 * t2 - s2 * t1; if (d == 0) continue;
                Vector3 x = (p * t2 - q * t1) * (1 / d), y = (q * s1 - p * s2) * (1 / d); right[a] += x; right[b] += x; right[c] += x; up[a] += y; up[b] += y; up[c] += y;
            }
            Vector4[] o = new Vector4[v.Length];
            for (int i = 0; i < v.Length; i++) { Vector3 x = right[i] - n[i] * Vector3.Dot(n[i], right[i]); float l = x.magnitude; if (l > 0) x = x * (1 / l); o[i] = new Vector4(x.x, x.y, x.z, Vector3.Dot(Vector3.Cross(n[i], x), up[i]) < 0 ? -1 : 1); }
            mesh.tangents = o;
        }
    }
    public static partial class UnityEngine_Gradient
    {
        public static void set_mode(Gradient g, GradientMode m) { }
        public static void set_colorKeys(Gradient g, GradientColorKey[] k) { g.SetKeys(k, g.alphaKeys); }
        public static void set_alphaKeys(Gradient g, GradientAlphaKey[] k) { g.SetKeys(g.colorKeys, k); }
    }
    public static partial class UnityEngine_Texture { public static void set_wrapModeU(Texture t, TextureWrapMode m) { t.wrapMode = m; } public static void set_wrapModeV(Texture t, TextureWrapMode m) { t.wrapMode = m; } }
    public static partial class UnityEngine_Texture2D
    {
        public static bool LoadImage(Texture2D t, byte[] b) { return ImageConversion.LoadImage(t, b); }
        public static bool Resize(Texture2D t, int w, int h) { return t.Reinitialize(w, h); }
        public static void SetPixels(Texture2D t, int x, int y, int w, int h, Color[] c) { t.SetPixels(x, y, w, h, c, 0); }
        public static Color[] GetPixels(Texture2D t, int x, int y, int w, int h) { return t.GetPixels(x, y, w, h, 0); }
    }
    public static partial class UnityEngine_RenderTexture
    {
        public static RenderTexture GetTemporary(int w, int h) { return new RenderTexture(w, h, 0); }
        public static RenderTexture GetTemporary(int w, int h, int d) { return new RenderTexture(w, h, d); }
        public static RenderTexture GetTemporary(int w, int h, int d, RenderTextureFormat f) { return new RenderTexture(w, h, d, f); }
        public static RenderTexture GetTemporary(int w, int h, int d, RenderTextureFormat f, RenderTextureReadWrite rw) { return new RenderTexture(w, h, d, f, rw); }
        public static RenderTexture GetTemporary(int w, int h, int d, RenderTextureFormat f, RenderTextureReadWrite rw, int aa) { RenderTexture t = new RenderTexture(w, h, d, f, rw); t.antiAliasing = aa; return t; }
        public static void ReleaseTemporary(RenderTexture t) { if (t == null) return; if (RenderTexture.active == t) RenderTexture.active = null; t.Release(); UnityEngine.Object.Destroy(t); }
        public static void set_isPowerOfTwo(RenderTexture t, bool b) { }
    }
    public static partial class UnityEngine_Animation { public static void set_cullingType(Animation a, AnimationCullingType t) { } public static void RemoveClip(Animation a, string n) { } public static void Rewind(Animation a) { foreach (AnimationState s in a) s.time = 0; } }
    public static partial class UnityEngine_AnimationState { public static bool get_enabled(AnimationState s) { return s.weight > 0; } }
    public static partial class UnityEngine_AudioSource
    {
        public static void set_minDistance(AudioSource a, float d) { }
        public static float get_minDistance(AudioSource a) { return 1; }
        public static void set_priority(AudioSource a, int p) { }
        public static void set_bypassEffects(AudioSource a, bool b) { }
        public static void set_bypassReverbZones(AudioSource a, bool b) { }
        public static void UnPause(AudioSource a) { a.Play(); }
    }
    public static partial class UnityEngine_Collider { public static PhysicMaterial get_material(Collider c) { return c.sharedMaterial; } }
    public static partial class UnityEngine_Joint { public static Vector3 get_currentTorque(Joint j) { return Vector3.zero; } }
    public static partial class UnityEngine_ParticleSystem
    {
        public static void Clear(ParticleSystem p) { }
        public static void SetParticles(ParticleSystem p, ParticleSystem.Particle[] all) { p.SetParticles(all, all == null ? 0 : all.Length); }
    }
    public static partial class UnityEngine_ParticleSystem_MainModule
    {
        public static void set_loop(ref ParticleSystem.MainModule m, bool b) { }
        public static void set_maxParticles(ref ParticleSystem.MainModule m, int n) { }
        public static void set_scalingMode(ref ParticleSystem.MainModule m, ParticleSystemScalingMode s) { }
        public static void set_gravityModifier(ref ParticleSystem.MainModule m, ParticleSystem.MinMaxCurve c) { }
        public static void set_startRotation(ref ParticleSystem.MainModule m, ParticleSystem.MinMaxCurve c) { }
        public static void set_startRotation3D(ref ParticleSystem.MainModule m, bool b) { }
        public static void set_startRotationX(ref ParticleSystem.MainModule m, ParticleSystem.MinMaxCurve c) { }
        public static void set_startRotationY(ref ParticleSystem.MainModule m, ParticleSystem.MinMaxCurve c) { }
        public static void set_startRotationZ(ref ParticleSystem.MainModule m, ParticleSystem.MinMaxCurve c) { }
    }
    public static partial class UnityEngine_ParticleSystem_ShapeModule
    {
        public static void set_enabled(ref ParticleSystem.ShapeModule m, bool b) { }
        public static void set_shapeType(ref ParticleSystem.ShapeModule m, ParticleSystemShapeType t) { }
        public static void set_angle(ref ParticleSystem.ShapeModule m, float a) { }
    }
    public static partial class UnityEngine_ParticleSystemRenderer { public static void set_sortMode(ParticleSystemRenderer r, ParticleSystemSortMode m) { } public static void set_mesh(ParticleSystemRenderer r, Mesh m) { } }
    public static partial class UnityEngine_WheelCollider { public static void set_brakeTorque(WheelCollider w, float t) { } }
    public static partial class UnityEngine_PlayerPrefs { public static void Save() { } }
    public static partial class UnityEngine_RenderSettings { public static UnityEngine.Rendering.AmbientMode get_ambientMode() { return UnityEngine.Rendering.AmbientMode.Flat; } }
    public static partial class UnityEngine_SystemInfo { public static bool get_supportsComputeShaders() { return false; } }

    // --- Unity: keys, and drawing by hand
    public static partial class UnityEngine_Input
    {
        static KeyCode Code(string n)
        {
            n = n.ToLower(); if (n.Length == 1) return (KeyCode)n[0];
            if (n[0] == 'f' && n.Length <= 3) { int f; if (int.TryParse(n.Substring(1), out f)) return KeyCode.F1 + f - 1; }
            if (n.StartsWith("mouse ")) return KeyCode.Mouse0 + (n[6] - '0');
            if (n.Length == 3 && n[0] == '[') return KeyCode.Keypad0 + (n[1] - '0');
            switch (n) { case "space": return KeyCode.Space; case "return": return KeyCode.Return; case "enter": return KeyCode.KeypadEnter; case "escape": return KeyCode.Escape; case "tab": return KeyCode.Tab; case "backspace": return KeyCode.Backspace; case "delete": return KeyCode.Delete; case "up": return KeyCode.UpArrow; case "down": return KeyCode.DownArrow; case "left": return KeyCode.LeftArrow; case "right": return KeyCode.RightArrow;
                case "left shift": return KeyCode.LeftShift; case "right shift": return KeyCode.RightShift; case "left ctrl": return KeyCode.LeftControl; case "right ctrl": return KeyCode.RightControl; case "left alt": return KeyCode.LeftAlt; case "right alt": return KeyCode.RightAlt; }
            return KeyCode.None;
        }
        public static bool GetKeyDown(string n) { return Input.GetKeyDown(Code(n)); }
        public static bool GetKeyUp(string n) { return Input.GetKeyUp(Code(n)); }
        public static bool GetKey(string n) { return Input.GetKey(Code(n)); }
        public static bool get_anyKeyDown() { return Input.inputString.Length > 0 || Input.GetMouseButtonDown(0) || Input.GetMouseButtonDown(1); }
        public static bool get_anyKey() { return Input.inputString.Length > 0 || Input.GetMouseButton(0) || Input.GetMouseButton(1); }
    }
    public static partial class UnityEngine_GL { public static void Vertex(Vector3 v) { GL.Vertex3(v.x, v.y, v.z); } public static void TexCoord2(float x, float y) { GL.TexCoord3(x, y, 0); } public static void TexCoord(Vector3 v) { GL.TexCoord3(v.x, v.y, v.z); } public static void Clear(bool depth, bool color, Color c) { } public static void set_modelview(Matrix4x4 m) { GL.MultMatrix(m); } }
    public static partial class UnityEngine_Graphics { public static void SetRenderTarget(RenderTexture t) { RenderTexture.active = t; } public static void DrawTexture(Rect r, Texture t) { GUI.DrawTexture(r, t); } }
    public static partial class UnityEngine_GUI
    {
        static GUIContent C(string s) { return new GUIContent(s); }
        public static int get_depth() { return 0; }
        public static Color get_backgroundColor() { return new Color(1, 1, 1, 1); }
        public static Color get_contentColor() { return new Color(1, 1, 1, 1); }
        public static bool Button(Rect r, Texture t, GUIStyle s) { return GUI.Button(r, new GUIContent(t), s); }
        public static bool Button(Rect r, GUIContent c) { return GUI.Button(r, c, GUI.skin.button); }
        public static bool RepeatButton(Rect r, string t, GUIStyle s) { return GUI.RepeatButton(r, C(t), s); }
        public static void Box(Rect r, GUIContent c) { GUI.Box(r, c, GUI.skin.box); }
        public static void Box(Rect r, Texture t, GUIStyle s) { GUI.Box(r, new GUIContent(t), s); }
        public static string TextField(Rect r, string t, int most, GUIStyle s) { string n = GUI.TextField(r, t, s); return n.Length > most ? n.Substring(0, most) : n; }
        public static Rect ModalWindow(int id, Rect r, GUI.WindowFunction f, string t) { return GUI.Window(id, r, f, t, GUI.skin.window); }
        public static Rect ModalWindow(int id, Rect r, GUI.WindowFunction f, GUIContent c) { return GUI.Window(id, r, f, c, GUI.skin.window); }
        public static Rect ModalWindow(int id, Rect r, GUI.WindowFunction f, string t, GUIStyle s) { return GUI.Window(id, r, f, t, s); }
        public static Rect ModalWindow(int id, Rect r, GUI.WindowFunction f, GUIContent c, GUIStyle s) { return GUI.Window(id, r, f, c, s); }
        public static Vector2 BeginScrollView(Rect r, Vector2 at, Rect inside) { return GUI.BeginScrollView(r, at, inside, false, false, GUI.skin.horizontalScrollbar, GUI.skin.verticalScrollbar, GUI.skin.scrollView); }
        public static Vector2 BeginScrollView(Rect r, Vector2 at, Rect inside, bool h, bool v) { return GUI.BeginScrollView(r, at, inside, h, v, GUI.skin.horizontalScrollbar, GUI.skin.verticalScrollbar, GUI.skin.scrollView); }
        public static Vector2 BeginScrollView(Rect r, Vector2 at, Rect inside, bool h, bool v, GUIStyle a, GUIStyle b) { return GUI.BeginScrollView(r, at, inside, h, v, a, b, GUI.skin.scrollView); }
    }
    public static partial class UnityEngine_GUILayout
    {
        public static void Label(Texture t, GUIStyle s, GUILayoutOption[] o) { GUILayout.Label(new GUIContent(t), s, o); }
        public static GUILayoutOption MaxWidth(float w) { return GUILayout.Width(w); }
        public static GUILayoutOption MaxHeight(float h) { return GUILayout.Height(h); }
        public static bool RepeatButton(string t, GUIStyle s, GUILayoutOption[] o) { return GUILayout.RepeatButton(t, o); }
        public static string TextArea(string t, int most, GUILayoutOption[] o) { string n = GUILayout.TextArea(t, o); return n.Length > most ? n.Substring(0, most) : n; }
    }
    public static partial class UnityEngine_GUILayoutUtility { public static Rect GetRect(float w, float h) { return GUILayoutUtility.GetRect(w, h, GUIStyle.none, new GUILayoutOption[0]); } public static Rect GetRect(float w, float h, GUILayoutOption[] o) { return GUILayoutUtility.GetRect(w, h, GUIStyle.none, o); } }
    public static partial class UnityEngine_GUIUtility
    {
        public static void RotateAroundPivot(float angle, Vector2 at) { Vector3 p = new Vector3(at.x, at.y, 0); Matrix4x4 there = UnityEngine_Matrix4x4.Translate(p), back = UnityEngine_Matrix4x4.Translate(p * -1f); GUI.matrix = GUI.matrix * there * Matrix4x4.TRS(Vector3.zero, Quaternion.Euler(0, 0, angle), new Vector3(1, 1, 1)) * back; }
        public static void ScaleAroundPivot(Vector2 by, Vector2 at) { Vector3 p = new Vector3(at.x, at.y, 0); GUI.matrix = GUI.matrix * UnityEngine_Matrix4x4.Translate(p) * UnityEngine_Matrix4x4.Scale(new Vector3(by.x, by.y, 1)) * UnityEngine_Matrix4x4.Translate(p * -1f); }
    }
}

// The script does the patching itself (modulemanager.js). Plugins still look for Module Manager,
// and some wait until it tells them that it is done. This library has its name, so they find it.
namespace UnityEngine { public static class Caching { public static bool ClearCache() { return true; } public static bool ready { get { return true; } } } }

namespace ModuleManager
{
    public static class ModuleManager { }

    [KSPAddon(KSPAddon.Startup.Instantly, true)]
    public class AfterPatching : MonoBehaviour
    {
        void Awake()
        {
            List<LoadingSystem> steps = LoadingScreen.Instance.loaders; int at = 0;
            while (at < steps.Count && !(steps[at] is GameDatabase)) at++;
            GameObject home = new GameObject("ModuleManager"); DontDestroyOnLoad(home);
            steps.Insert(Math.Min(at + 1, steps.Count), home.AddComponent<TellPlugins>());
        }
    }

    // The sounds of mods. The browser unpacks them, this makes them known to the game. See start.js.
    public static class ModSounds
    {
        static float[] room;
        public static float[] Room(int size) { return room = new float[size]; }
        public static void Add(string name, int channels, int rate)
        {
            AudioClip clip = AudioClip.Create(name, room.Length / channels, channels, rate, false);
            clip.SetData(room, 0); clip.name = name; room = null; GameDatabase.Instance.databaseAudio.Add(clip);
        }
    }

    public class TellPlugins : LoadingSystem
    {
        const System.Reflection.BindingFlags Any = System.Reflection.BindingFlags.Public | System.Reflection.BindingFlags.NonPublic;
        bool done;
        public override bool IsReady() { return done; }
        public override string ProgressTitle() { return "Starting plugins"; }
        public override float ProgressFraction() { return done ? 1 : 0; }
        public override void StartLoad()
        {
            Debug.Log("[ModuleManager] The files are loaded");
            // The game read these lists before the files of mods were there. ModuleManager has it read them again, and so do we.
            try { PartResourceLibrary.Instance.LoadDefinitions(); } catch (Exception e) { Debug.LogException(e); }
            try { GameDatabase.Instance.ExperienceConfigs.LoadTraitConfigs(); } catch (Exception e) { Debug.LogException(e); }
            try { PartUpgradeManager.Handler.FillUpgrades(); } catch (Exception e) { Debug.LogException(e); }
            System.Reflection.Assembly game = typeof(GameDatabase).Assembly;
            foreach (AssemblyLoader.LoadedAssembly a in AssemblyLoader.loadedAssemblies)
            {
                if (a.assembly == null || a.assembly == game || a.name == "KSP") continue;
                foreach (Type t in a.assembly.GetTypes()) if (!t.IsGenericTypeDefinition) Tell(t, null, System.Reflection.BindingFlags.Static);
            }
            foreach (UnityEngine.Object o in FindObjectsOfType(typeof(MonoBehaviour))) Tell(o.GetType(), o, System.Reflection.BindingFlags.Instance);
            done = true;
        }
        void Tell(Type t, object on, System.Reflection.BindingFlags kind)
        {
            try
            {
                System.Reflection.MethodInfo m = t.GetMethod("ModuleManagerPostLoad", Any | kind, null, Type.EmptyTypes, null); if (m == null) return;
                IEnumerator more = m.Invoke(on, null) as IEnumerator; if (more != null) ((on as MonoBehaviour) ?? this).StartCoroutine(more);
            }
            catch (Exception e) { Debug.LogException(e.InnerException ?? e); }
        }
    }
}
