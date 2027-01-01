// Functions that single mods want and the browser game left out, each built from what the game still has. See Extras.cs for the rules.
using System; using System.Collections; using System.Collections.Generic; using System.Globalization; using System.IO; using System.Linq; using System.Reflection; using System.Text; using UnityEngine; using UnityEngine.Rendering;
namespace System
{
    namespace Net { public static class WebUtility { public static string UrlEncode(string s) { return s == null ? null : Uri.EscapeDataString(s).Replace("%20", "+"); } public static string UrlDecode(string s) { return s == null ? null : Uri.UnescapeDataString(s.Replace('+', ' ')); } } }
    namespace Runtime.InteropServices
    {
        public struct OSPlatform { string name; public static OSPlatform Windows { get { return new OSPlatform { name = "WINDOWS" }; } } public static OSPlatform Linux { get { return new OSPlatform { name = "LINUX" }; } } public static OSPlatform OSX { get { return new OSPlatform { name = "OSX" }; } } public override string ToString() { return name; } }
        public static class RuntimeInformation { public static bool IsOSPlatform(OSPlatform p) { return p.ToString() == "LINUX"; } public static string OSDescription { get { return "Linux (browser)"; } } }
    }
}
namespace System.Collections
{
    public class BitArray : IEnumerable
    {
        readonly bool[] v; public BitArray(byte[] b) { v = new bool[b.Length * 8]; for (int i = 0; i < v.Length; i++) v[i] = (b[i >> 3] >> (i & 7) & 1) != 0; }
        public BitArray(int n) { v = new bool[n]; } public BitArray(int n, bool x) { v = new bool[n]; for (int i = 0; i < n; i++) v[i] = x; } public BitArray(bool[] b) { v = (bool[])b.Clone(); }
        public int Count { get { return v.Length; } } public int Length { get { return v.Length; } } public bool this[int i] { get { return v[i]; } set { v[i] = value; } } public bool Get(int i) { return v[i]; } public void Set(int i, bool x) { v[i] = x; } public void SetAll(bool x) { for (int i = 0; i < v.Length; i++) v[i] = x; } public IEnumerator GetEnumerator() { return v.GetEnumerator(); }
    }
    namespace ObjectModel
    {
        public abstract class KeyedCollection<TKey, TItem> : Collection<TItem>
        {
            readonly IEqualityComparer<TKey> how; readonly Dictionary<TKey, TItem> find;
            protected KeyedCollection() : this(null, 0) { } protected KeyedCollection(IEqualityComparer<TKey> c) : this(c, 0) { } protected KeyedCollection(IEqualityComparer<TKey> c, int from) { how = c ?? EqualityComparer<TKey>.Default; find = new Dictionary<TKey, TItem>(how); }
            public IEqualityComparer<TKey> Comparer { get { return how; } } protected IDictionary<TKey, TItem> Dictionary { get { return find; } }
            public TItem this[TKey k] { get { return find[k]; } } public bool Contains(TKey k) { return find.ContainsKey(k); } public bool TryGetValue(TKey k, out TItem v) { return find.TryGetValue(k, out v); }
            public bool Remove(TKey k) { TItem v; return find.TryGetValue(k, out v) && Remove(v); }
            protected abstract TKey GetKeyForItem(TItem v); protected void ChangeItemKey(TItem v, TKey k) { TKey old = GetKeyForItem(v); if (how.Equals(old, k)) return; find.Remove(old); if (k != null) find.Add(k, v); }
            protected override void ClearItems() { base.ClearItems(); find.Clear(); } protected override void InsertItem(int i, TItem v) { TKey k = GetKeyForItem(v); if (k != null) find.Add(k, v); base.InsertItem(i, v); }
            protected override void RemoveItem(int i) { TKey k = GetKeyForItem(Items[i]); if (k != null) find.Remove(k); base.RemoveItem(i); } protected override void SetItem(int i, TItem v) { TKey a = GetKeyForItem(Items[i]), b = GetKeyForItem(v); if (a != null) find.Remove(a); if (b != null) find[b] = v; base.SetItem(i, v); }
        }
    }
}
// Two small helper mods that others expect to be installed. If the real ones are there, those are used.
namespace Shabby
{
    public static class Shabby
    {
        static Dictionary<string, Shader> own;
        // The shaders in the .shab files of mods, and then those of the game.
        public static Shader FindShader(string name)
        {
            if (own == null)
            {
                own = new Dictionary<string, Shader>();
                foreach (string file in Directory.GetFiles(KSPUtil.ApplicationRootPath + "GameData", "*.shab", SearchOption.AllDirectories))
                    try { AssetBundle b = Extra.UnityEngine_AssetBundle.Open(File.ReadAllBytes(file)); if (b != null) foreach (UnityEngine.Object o in Extra.UnityEngine_AssetBundle.LoadAllAssets(b, typeof(Shader))) own[((Shader)o).name] = (Shader)o; }
                    catch (Exception e) { Debug.LogException(e); }
            }
            Shader s; if (own.TryGetValue(name, out s) && s != null && s.isSupported) return s;
            foreach (UnityEngine.Object o in Resources.FindObjectsOfTypeAll(typeof(Shader))) if (((Shader)o).name == name) return (Shader)o;
            return Shader.Find(name);
        }
    }
}
namespace ROUtils { public class DragCubeTool : MonoBehaviour { public static DragCubeTool UpdateDragCubes(Part p, string shape, bool others) { return null; } public static DragCubeTool UpdateDragCubes(Part p) { return null; } } }
namespace Extra
{
    // The engine can't draw a shape "just for this picture" any more, so real objects stand in and disappear at the next one.
    public class DrawnShapes : MonoBehaviour
    {
        class Item { public GameObject o; public MeshFilter f; public MeshRenderer r; public Mesh mesh; public Material look; public int part, frame; }
        static readonly List<Item> all = new List<Item>(); static GameObject home; static readonly MaterialPropertyBlock none = new MaterialPropertyBlock();
        void Update() { int now = Time.frameCount; foreach (Item i in all) if (i.frame >= 0 && i.frame < now) { i.frame = -1; if (i.o != null) i.o.SetActive(false); } }
        public static void Draw(Mesh mesh, Matrix4x4 m, Material look, int layer, int part, MaterialPropertyBlock more, ShadowCastingMode shadows, bool receive)
        {
            if (mesh == null || look == null) return; int now = Time.frameCount; Vector4 x = m.GetColumn(0), y = m.GetColumn(1), z = m.GetColumn(2), p = m.GetColumn(3); Vector3 at = new Vector3(p.x, p.y, p.z); Item free = null;
            if (home == null) { home = new GameObject("DrawnShapes"); UnityEngine.Object.DontDestroyOnLoad(home); home.AddComponent<DrawnShapes>(); all.Clear(); }
            foreach (Item i in all)
            {
                if (i.frame == now) { if (i.mesh == mesh && i.look == look && i.part == part && (i.o.transform.position - at).magnitude < 1e-4f) return; } // the same shape for a second camera
                else if (i.frame < 0 && free == null && i.o != null) free = i;
            }
            if (free == null) { free = new Item { o = new GameObject("drawn shape") }; UnityEngine.Object.DontDestroyOnLoad(free.o); free.f = free.o.AddComponent<MeshFilter>(); free.r = free.o.AddComponent<MeshRenderer>(); all.Add(free); }
            float sx = new Vector3(x.x, x.y, x.z).magnitude, sy = new Vector3(y.x, y.y, y.z).magnitude, sz = new Vector3(z.x, z.y, z.z).magnitude; bool turned = (x.y * y.z - x.z * y.y) * z.x + (x.z * y.x - x.x * y.z) * z.y + (x.x * y.y - x.y * y.x) * z.z < 0;
            free.mesh = mesh; free.look = look; free.part = part; free.frame = now; free.o.layer = layer; free.f.sharedMesh = mesh;
            Transform t = free.o.transform; t.position = at; if (sy > 0 && sz > 0) t.rotation = Quaternion.LookRotation(new Vector3(z.x, z.y, z.z), new Vector3(y.x, y.y, y.z)); t.localScale = new Vector3(turned ? -sx : sx, sy, sz);
            Material[] looks = new Material[part + 1]; looks[part] = look; free.r.sharedMaterials = looks; free.r.SetPropertyBlock(more ?? none); free.r.shadowCastingMode = shadows; free.r.receiveShadows = receive; free.o.SetActive(true);
        }
    }
    // --- .NET
    public static class System_Convert
    {
        public static string ToString(short v) { return v.ToString(CultureInfo.CurrentCulture); } public static string ToString(int v) { return v.ToString(CultureInfo.CurrentCulture); } public static string ToString(float v) { return v.ToString(CultureInfo.CurrentCulture); }
        public static string ToString(double v, IFormatProvider f) { return v.ToString(f); } public static ushort ToUInt16(string s) { return (ushort)(s == null ? 0 : int.Parse(s)); }
        public static char ToChar(string s) { if (s == null) throw new ArgumentNullException("value"); if (s.Length != 1) throw new FormatException("String must be exactly one character long."); return s[0]; }
    }
    public static class System_UInt16 { public static ushort Parse(string s) { return checked((ushort)int.Parse(s)); } }
    public static class System_SByte { public static sbyte Parse(string s) { return checked((sbyte)int.Parse(s)); } }
    public static class System_Decimal { public static decimal Parse(string s) { return decimal.Parse(s, NumberStyles.Number, CultureInfo.CurrentCulture); } }
    public static class System_Char { public static double GetNumericValue(char c) { return c >= '0' && c <= '9' ? c - '0' : -1; } }
    public static partial class System_Math { public static long Abs(long v) { return v < 0 ? -v : v; } public static decimal Abs(decimal v) { return v < 0 ? 0m - v : v; } public static uint Max(uint a, uint b) { return a > b ? a : b; } public static decimal Floor(decimal v) { decimal t = decimal.Truncate(v); return v < t ? t - 1m : t; } }
    public static partial class System_String
    {
        public static string Join(string by, object[] all) { if (all == null) throw new ArgumentNullException("values"); StringBuilder b = new StringBuilder(); for (int i = 0; i < all.Length; i++) { if (i > 0) b.Append(by); if (all[i] != null) b.Append(all[i].ToString()); } return b.ToString(); }
        public static int Compare(string a, int i, string b, int k, int n) { return string.Compare(a == null ? null : a.Substring(i, Math.Min(n, a.Length - i)), b == null ? null : b.Substring(k, Math.Min(n, b.Length - k))); }
        static readonly Dictionary<string, string> interned = new Dictionary<string, string>();
        public static string Intern(string s) { string o; if (interned.TryGetValue(s, out o)) return o; interned[s] = s; return s; }
    }
    public static class System_StringComparer { public static StringComparer get_CurrentCultureIgnoreCase() { return StringComparer.OrdinalIgnoreCase; } public static StringComparer get_CurrentCulture() { return StringComparer.Ordinal; } }
    public static class System_DateTimeOffset { public static DateTimeOffset get_Now() { return new DateTimeOffset(DateTime.Now); } }
    public static class System_Version { public static short get_MinorRevision(Version v) { return (short)(v.Revision & 0xffff); } }
    public static class System_MissingMemberException { public static MissingMemberException New(string type, string member) { return new MissingMemberException("Member not found: '" + type + "." + member + "'"); } }
    public static class System_Type { const BindingFlags All = BindingFlags.Public | BindingFlags.Instance | BindingFlags.Static; public static Type GetNestedType(Type t, string n) { return t.GetNestedType(n, All); } }
    public static class System_UriBuilder { public static UriBuilder New(string s) { return new UriBuilder(new Uri(s)); } public static string get_Path(UriBuilder b) { return b.Uri.AbsolutePath; } }
    public static class System_Delegate { public static Delegate CreateDelegate(Type t, object on, MethodInfo m, bool fail) { try { return Delegate.CreateDelegate(t, on, m); } catch (Exception) { if (fail) throw; return null; } } }
    public static class System_Globalization_CompareInfo { public static int IndexOf(CompareInfo c, string s, string what, CompareOptions o) { return s.IndexOf(what, (o & (CompareOptions.IgnoreCase | CompareOptions.OrdinalIgnoreCase)) != 0 ? StringComparison.OrdinalIgnoreCase : StringComparison.Ordinal); } }
    public static class System_IO_File
    {
        public static string[] ReadAllLines(string p, Encoding e) { return File.ReadAllLines(p); } public static void WriteAllText(string p, string s, Encoding e) { File.WriteAllText(p, s); }
        public static void Replace(string from, string to, string old) { byte[] b = File.ReadAllBytes(from); if (old != null && File.Exists(to)) File.WriteAllBytes(old, File.ReadAllBytes(to)); File.WriteAllBytes(to, b); File.Delete(from); }
    }
    public static partial class System_Text_StringBuilder { public static StringBuilder Insert(StringBuilder b, int at, string s, int n) { for (int i = 0; i < n; i++) b.Insert(at, s); return b; } }
    public static partial class System_Collections_Generic_HashSet_1 { public static HashSet<T> New<T>(int size) { return new HashSet<T>(); } }
    public static partial class System_Collections_Generic_Queue_1 { public static bool TryDequeue<T>(Queue<T> q, out T v) { bool any = q.Count > 0; v = any ? q.Dequeue() : default(T); return any; } }
    public static class System_Collections_Generic_Dictionary_2 { public static bool Remove<K, V>(Dictionary<K, V> d, K key, out V v) { return d.TryGetValue(key, out v) && d.Remove(key); } }
    public static class System_Runtime_CompilerServices_ConditionalWeakTable_2 { public static V GetOrCreateValue<K, V>(System.Runtime.CompilerServices.ConditionalWeakTable<K, V> t, K key) where K : class where V : class { V v; if (t.TryGetValue(key, out v)) return v; v = (V)Activator.CreateInstance(typeof(V)); t.Add(key, v); return v; } }
    public static partial class System_Linq_Enumerable
    {
        public static IEnumerable<T> Append<T>(IEnumerable<T> s, T last) { foreach (T x in s) yield return x; yield return last; }
        public static HashSet<T> ToHashSet<T>(IEnumerable<T> s) { return new HashSet<T>(s); }
    }
    public static class System_Reflection_MethodBase { public static bool get_IsFinal(MethodBase m) { return (m.Attributes & MethodAttributes.Final) != 0; } }
    public static class System_Reflection_MethodInfo
    {
        public static MethodInfo GetBaseDefinition(MethodInfo m)
        {
            MethodInfo first = m; if (!m.IsVirtual) return m; ParameterInfo[] p = m.GetParameters();
            for (Type t = m.DeclaringType.BaseType; t != null; t = t.BaseType)
                foreach (MethodInfo q in t.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.DeclaredOnly))
                {
                    if (q.Name != m.Name || !q.IsVirtual) continue; ParameterInfo[] o = q.GetParameters(); bool same = o.Length == p.Length; for (int i = 0; same && i < o.Length; i++) same = o[i].ParameterType == p[i].ParameterType;
                    if (same) first = q;
                }
            return first;
        }
    }
    public static partial class System_Collections_Generic_LinkedList_1
    {
        // The node stays the same object, the new value takes its place in front.
        public static LinkedListNode<T> AddBefore<T>(LinkedList<T> l, LinkedListNode<T> node, T x) { LinkedListNode<T> before = node.Previous; return before == null ? l.AddFirst(x) : AddAfter(l, before, x); }
    }
    public static class System_Threading_Thread { public static void Join(System.Threading.Thread t) { } public static void set_Priority(System.Threading.Thread t, System.Threading.ThreadPriority p) { } }

    // --- Unity: shapes and textures
    public static partial class UnityEngine_Mesh
    {
        static T[] Part<T>(T[] all, int from, int n) { if (from == 0 && n == all.Length) return all; T[] p = new T[n]; Array.Copy(all, from, p, 0, n); return p; }
        public static void SetVertices(Mesh m, Vector3[] v, int from, int n) { m.vertices = Part(v, from, n); }
        public static void SetUVs(Mesh m, int k, Vector2[] v, int from, int n) { m.SetUVs(k, new List<Vector2>(Part(v, from, n))); }
        public static void SetUVs(Mesh m, int k, List<Vector4> v) { m.SetSizedArrayForChannel((VertexAttribute)(4 + k), 0, 4, v.ToArray(), v.Count, 0, v.Count, 0); }
        public static IndexFormat get_indexFormat(Mesh m) { return IndexFormat.UInt16; } public static void set_indexFormat(Mesh m, IndexFormat f) { } // more than 65,535 points in one shape are not possible here
        public static void SetColors(Mesh m, Color32[] v, int from, int n) { m.colors32 = Part(v, from, n); }
        public static void GetNormals(Mesh m, List<Vector3> v) { v.Clear(); v.AddRange(m.normals); }
        public static void GetTriangles(Mesh m, List<int> v, int part) { v.Clear(); v.AddRange(m.GetTriangles(part)); }
        public static uint GetIndexCount(Mesh m, int part) { return (uint)m.GetIndices(part).Length; }
        public static void SetIndices(Mesh m, List<int> v, MeshTopology t, int part, bool bounds, int first) { m.SetIndices(v.ToArray(), t, part, bounds, first); }
        public static void CombineMeshes(Mesh m, CombineInstance[] all) { m.CombineMeshesImpl(all, true, true, false); }
        public static void CombineMeshes(Mesh m, CombineInstance[] all, bool one) { m.CombineMeshesImpl(all, one, true, false); }
        public static void CombineMeshes(Mesh m, CombineInstance[] all, bool one, bool place) { m.CombineMeshesImpl(all, one, place, false); }
    }
    public static partial class UnityEngine_Graphics
    {
        public static void DrawMesh(Mesh m, Matrix4x4 at, Material l, int layer) { DrawnShapes.Draw(m, at, l, layer, 0, null, ShadowCastingMode.On, true); }
        public static void DrawMesh(Mesh m, Matrix4x4 at, Material l, int layer, Camera c) { DrawnShapes.Draw(m, at, l, layer, 0, null, ShadowCastingMode.On, true); }
        public static void DrawMesh(Mesh m, Matrix4x4 at, Material l, int layer, Camera c, int part) { DrawnShapes.Draw(m, at, l, layer, part, null, ShadowCastingMode.On, true); }
        public static void DrawMesh(Mesh m, Matrix4x4 at, Material l, int layer, Camera c, int part, MaterialPropertyBlock b) { DrawnShapes.Draw(m, at, l, layer, part, b, ShadowCastingMode.On, true); }
        public static void DrawMesh(Mesh m, Matrix4x4 at, Material l, int layer, Camera c, int part, MaterialPropertyBlock b, bool shadows, bool receive) { DrawnShapes.Draw(m, at, l, layer, part, b, shadows ? ShadowCastingMode.On : ShadowCastingMode.Off, receive); }
        public static void DrawMesh(Mesh m, Matrix4x4 at, Material l, int layer, Camera c, int part, MaterialPropertyBlock b, ShadowCastingMode shadows, bool receive) { DrawnShapes.Draw(m, at, l, layer, part, b, shadows, receive); }
        public static void DrawMesh(Mesh m, Vector3 p, Quaternion q, Material l, int layer) { DrawnShapes.Draw(m, Matrix4x4.TRS(p, q, new Vector3(1, 1, 1)), l, layer, 0, null, ShadowCastingMode.On, true); }
        public static void CopyTexture(Texture a, Texture b) { Graphics.CopyTexture(a, 0, 0, b, 0, 0); }
        public static void DrawTexture(Rect r, Texture t, Material m) { Graphics.DrawTexture(r, t, new Rect(0, 0, 1, 1), 0, 0, 0, 0, new Color(.5f, .5f, .5f, .5f), m, -1); }
        public static void DrawTexture(Rect r, Texture t, Rect from, int l, int ri, int to, int bo, Material m) { Graphics.DrawTexture(r, t, from, l, ri, to, bo, new Color(.5f, .5f, .5f, .5f), m, -1); }
        public static void DrawTexture(Rect r, Texture t, Rect from, int l, int ri, int to, int bo, Color c, Material m) { Graphics.DrawTexture(r, t, from, l, ri, to, bo, c, m, -1); }
        public static void Blit(Texture a, RenderTexture b, Vector2 size, Vector2 place) { Graphics.Blit(a, b); }
        public static void BlitMultiTap(Texture a, RenderTexture b, Material m, Vector2[] at) { Graphics.Blit(a, b, m); }
    }
    public static partial class UnityEngine_GL
    {
        public static void LoadIdentity() { GL.MultMatrix(Matrix4x4.TRS(Vector3.zero, Quaternion.Euler(0, 0, 0), new Vector3(1, 1, 1))); }
        public static void LoadPixelMatrix(float l, float r, float b, float t)
        {
            LoadIdentity(); GL.LoadProjectionMatrix(new Matrix4x4(new Vector4(2 / (r - l), 0, 0, 0), new Vector4(0, 2 / (t - b), 0, 0), new Vector4(0, 0, -2 / 101f, 0), new Vector4(-(r + l) / (r - l), -(t + b) / (t - b), -99 / 101f, 1)));
        }
    }
    public static partial class UnityEngine_Camera
    {
        public static bool get_allowHDR(Camera c) { return false; } public static void set_eventMask(Camera c, int v) { } public static void set_forceIntoRenderTexture(Camera c, bool v) { } public static void set_transparencySortMode(Camera c, TransparencySortMode v) { }
        // The engine lost its own way to film in all directions, so the camera turns around and the six pictures are copied over.
        static bool Film(Camera c, Texture to, int faces, RenderTextureFormat f)
        {
            int size = to.width; RenderTexture one = RenderTexture.GetTemporary(size, size, 24, f), was = c.targetTexture; Quaternion turned = c.transform.rotation; float angle = c.fieldOfView, aspect = c.aspect;
            c.fieldOfView = 90; c.aspect = 1; c.targetTexture = one;
            for (int k = 0; k < 6; k++)
            {
                if ((faces & 1 << k) == 0) continue;
                c.transform.rotation = k == 0 ? Quaternion.Euler(0, 90, 180) : k == 1 ? Quaternion.Euler(0, -90, 180) : k == 2 ? Quaternion.Euler(-90, 0, 0) : k == 3 ? Quaternion.Euler(90, 0, 0) : k == 4 ? Quaternion.Euler(0, 0, 180) : Quaternion.Euler(0, 180, 180);
                c.Render(); Graphics.CopyTexture(one, 0, 0, to, k, 0);
            }
            c.targetTexture = was; c.transform.rotation = turned; c.fieldOfView = angle; c.aspect = aspect; RenderTexture.ReleaseTemporary(one); return true;
        }
        public static bool RenderToCubemap(Camera c, RenderTexture to, int faces) { return Film(c, to, faces, to.format); }
        public static bool RenderToCubemap(Camera c, RenderTexture to) { return Film(c, to, 63, to.format); }
        public static bool RenderToCubemap(Camera c, Cubemap to, int faces) { return Film(c, to, faces, RenderTextureFormat.ARGB32); }
        public static bool RenderToCubemap(Camera c, Cubemap to) { return Film(c, to, 63, RenderTextureFormat.ARGB32); }
    }
    public static partial class UnityEngine_Material
    {
        public static void SetShaderPassEnabled(Material m, string n, bool on) { }
        public static Vector4 GetVector(Material m, string n) { return m.GetVector(Shader.PropertyToID(n)); }
        public static void SetInt(Material m, int n, int v) { m.SetFloat(n, v); }
        public static bool IsKeywordEnabled(Material m, string k) { foreach (string s in m.shaderKeywords) if (s == k) return true; return false; }
    }
    public static partial class UnityEngine_Bounds
    {
        static float Hold(float v, float a, float b) { return v < a ? a : v > b ? b : v; }
        public static Vector3 ClosestPoint(ref Bounds b, Vector3 p) { Vector3 a = b.min, z = b.max; return new Vector3(Hold(p.x, a.x, z.x), Hold(p.y, a.y, z.y), Hold(p.z, a.z, z.z)); }
    }
    public static partial class UnityEngine_Matrix4x4 { public static Matrix4x4 Rotate(Quaternion q) { return Matrix4x4.TRS(Vector3.zero, q, new Vector3(1, 1, 1)); } }
    public static partial class UnityEngine_Mathf { public static int ClosestPowerOfTwo(int v) { int up = 1; while (up < v) up <<= 1; return up - v <= v - (up >> 1) ? up : up >> 1; } }

    // --- Unity: windows
    public static partial class UnityEngine_GUIUtility
    {
        public static void ExitGUI() { throw new ExitGUIException(""); }
        public static Rect GUIToScreenRect(Rect r) { Vector2 p = GUIUtility.GUIToScreenPoint(new Vector2(r.x, r.y)); return new Rect(p.x, p.y, r.width, r.height); }
    }
    public static class UnityEngine_GUISettings { public static void set_cursorColor(GUISettings s, Color c) { } }
    public static class UnityEngine_Event { public static bool get_isScrollWheel(Event e) { return e.type == EventType.ScrollWheel; } }
    public static class UnityEngine_GUIStyle { public static Vector2 CalcScreenSize(GUIStyle s, Vector2 v) { return new Vector2(v.x + s.padding.horizontal, v.y + s.padding.vertical); } public static TextClipping get_clipping(GUIStyle s) { return TextClipping.Clip; } }
    public static partial class UnityEngine_GUI
    {
        public static void BeginGroup(Rect r, GUIContent c) { GUI.BeginGroup(r, c, GUIStyle.none); }
        public static string TextArea(Rect r, string t, int max, GUIStyle s) { string v = GUI.TextArea(r, t, s); return max >= 0 && v.Length > max ? v.Substring(0, max) : v; }
        public static Vector2 BeginScrollView(Rect r, Vector2 p, Rect v, GUIStyle a, GUIStyle b) { return GUI.BeginScrollView(r, p, v, false, false, a, b, GUIStyle.none); }
    }
    public static partial class UnityEngine_GUILayout
    {
        public static void BeginArea(Rect r, GUIStyle s) { GUILayout.BeginArea(r, new GUIContent(""), s); }
        public static string TextArea(string t, int max, GUIStyle s, GUILayoutOption[] o) { string v = GUILayout.TextArea(t, s, o); return max >= 0 && v.Length > max ? v.Substring(0, max) : v; }
        public static Vector2 BeginScrollView(Vector2 p, GUIStyle a, GUIStyle b, GUILayoutOption[] o) { return GUILayout.BeginScrollView(p, false, false, a, b, GUIStyle.none, o); }
        public static void BeginVertical(string t, GUIStyle s, GUILayoutOption[] o) { GUILayout.BeginVertical(new GUIContent(t), s, o); }
        public static void Box(GUIContent c, GUILayoutOption[] o) { GUILayout.Box(c, Skin("box"), o); }
        public static bool RepeatButton(GUIContent c, GUIStyle s, GUILayoutOption[] o) { return GUI.RepeatButton(GUILayoutUtility.GetRect(c, s, o), c, s); }
        public static bool RepeatButton(Texture t, GUILayoutOption[] o) { return RepeatButton(new GUIContent(t), Skin("button"), o); }
        public static int Toolbar(int n, GUIContent[] c, GUILayoutOption[] o) { return GUILayout.SelectionGrid(n, c, c.Length, Skin("button"), o); }
        public static string PasswordField(string t, char hide, GUIStyle s, GUILayoutOption[] o) { return GUILayout.TextField(t, s, o); }
        static GUIStyle Skin(string n) { return GUI.skin.FindStyle(n); }
    }
    // --- Unity: letters
    public static class UnityEngine_CharacterInfo
    {
        static Vector2 At(ref CharacterInfo c, int x, int y) { return new Vector2(c.uv.x + x * c.uv.width, c.uv.y + y * c.uv.height); }
        public static int get_minX(ref CharacterInfo c) { return (int)c.vert.x; } public static int get_maxX(ref CharacterInfo c) { return (int)(c.vert.x + c.vert.width); }
        public static int get_maxY(ref CharacterInfo c) { return (int)c.vert.y; } public static int get_minY(ref CharacterInfo c) { return (int)(c.vert.y + c.vert.height); }
        public static Vector2 get_uvBottomLeft(ref CharacterInfo c) { return At(ref c, 0, 0); } public static Vector2 get_uvTopRight(ref CharacterInfo c) { return At(ref c, 1, 1); }
        public static Vector2 get_uvBottomRight(ref CharacterInfo c) { return c.flipped ? At(ref c, 0, 1) : At(ref c, 1, 0); } public static Vector2 get_uvTopLeft(ref CharacterInfo c) { return c.flipped ? At(ref c, 1, 0) : At(ref c, 0, 1); }
    }
    public static class UnityEngine_Font
    {
        public static int GetMaxVertsForString(string s) { return s.Length * 4 + 4; } public static void RequestCharactersInTexture(Font f, string s, int size) { f.RequestCharactersInTexture(s, size, FontStyle.Normal); }
        public static int get_ascent(Font f) { return (int)(f.fontSize * .93f); } public static int get_lineHeight(Font f) { return (int)(f.fontSize * 1.17f); }
    }
    public static class UnityEngine_ParticleSystem_MinMaxGradient
    {
        public static ParticleSystem.MinMaxGradient op_Implicit(Gradient g) { return new ParticleSystem.MinMaxGradient { m_Mode = 1, m_GradientMax = g }; }
        public static ParticleSystem.MinMaxGradient New(Color a, Color b) { return new ParticleSystem.MinMaxGradient { m_Mode = 2, m_ColorMin = a, m_ColorMax = b }; }
    }
    public static class UnityEngine_ParticleSystem_Burst { public static ParticleSystem.Burst New(float t, short n) { return new ParticleSystem.Burst(t, n, n); } }
    // --- Unity: the rest
    public static class UnityEngine_Random
    {
        public static Color ColorHSV() { return ColorHSV(0, 1, 0, 1, 0, 1); } public static Color ColorHSV(float a, float b) { return ColorHSV(a, b, 0, 1, 0, 1); } public static Color ColorHSV(float a, float b, float c, float d) { return ColorHSV(a, b, c, d, 0, 1); }
        public static Color ColorHSV(float a, float b, float c, float d, float e, float f) { return Color.HSVToRGB(UnityEngine.Random.Range(a, b), UnityEngine.Random.Range(c, d), UnityEngine.Random.Range(e, f)); }
    }
    public static class UnityEngine_AssetBundleCreateRequest { public static AssetBundle get_assetBundle(AssetBundleCreateRequest r) { AssetBundle b; UnityEngine_AssetBundle.asked.TryGetValue(r, out b); return b; } }
    public static class UnityEngine_Animator { public static void set_logWarnings(Animator a, bool v) { } public static void set_speed(Animator a, float v) { } }
    public static partial class UnityEngine_GameObject
    {
        public static void SendMessage(GameObject o, string n) { o.SendMessage(n, null, SendMessageOptions.RequireReceiver); } public static Component GetComponentInChildren(GameObject o, Type t) { return o.GetComponentInChildren(t, false); }
    }
    public static partial class UnityEngine_AudioSource
    {
        public static void PlayClipAtPoint(AudioClip c, Vector3 at) { PlayClipAtPoint(c, at, 1); }
        public static void PlayClipAtPoint(AudioClip c, Vector3 at, float loud) { if (c == null) return; GameObject o = new GameObject("One shot audio"); o.transform.position = at; AudioSource s = o.AddComponent<AudioSource>(); s.clip = c; s.spatialBlend = 1; s.volume = loud; s.Play(); UnityEngine.Object.Destroy(o, c.length + .1f); }
        public static int get_timeSamples(AudioSource s) { return s.clip == null ? 0 : (int)(s.time * Rate(s.clip)); } static float Rate(AudioClip c) { return c.length > 0 ? c.samples / c.length : 44100; } public static void set_timeSamples(AudioSource s, int v) { if (s.clip != null) s.time = v / Rate(s.clip); }
        public static void set_ignoreListenerVolume(AudioSource s, bool v) { } public static void SetCustomCurve(AudioSource s, AudioSourceCurveType t, AnimationCurve c) { }
    }
}
