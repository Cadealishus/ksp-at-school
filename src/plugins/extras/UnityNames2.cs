// More names of things in the game, for More.cs. Nothing here runs: only the names and types count.
using System; using System.Collections; using System.Collections.Generic;
namespace UnityEngine
{
  public enum MeshTopology { Triangles = 0, Quads = 2, Lines = 3, LineStrip = 4, Points = 5 } public enum CubemapFace { PositiveX, NegativeX, PositiveY, NegativeY, PositiveZ, NegativeZ } public enum FontStyle { Normal, Bold, Italic, BoldAndItalic } public enum TextClipping { Overflow, Clip }
  public enum AudioSourceCurveType { CustomRolloff } public enum TransparencySortMode { Default } public enum SendMessageOptions { RequireReceiver, DontRequireReceiver } public enum EventType { ScrollWheel = 6 }
  namespace Rendering { public enum VertexAttribute { Position } public enum VertexAttributeFormat { Float32 } public enum MeshUpdateFlags { Default } public enum ShadowCastingMode { Off, On, TwoSided, ShadowsOnly } public enum IndexFormat { UInt16, UInt32 } }
  public class MaterialPropertyBlock { } public class MeshFilter : Component { public Mesh sharedMesh { get; set; } } public class MeshRenderer : Renderer { } public partial class Renderer { public void SetPropertyBlock(MaterialPropertyBlock b) { } public Rendering.ShadowCastingMode shadowCastingMode { get; set; } public bool receiveShadows { get; set; } }
  public struct Color32 { } public struct CombineInstance { }
  public class AsyncOperation : YieldInstruction { public bool isDone { get { return true; } } public float progress { get { return 1; } } public event Action<AsyncOperation> completed; } public class AssetBundleCreateRequest : AsyncOperation { } public class AssetBundleRequest : AsyncOperation { } public class YieldInstruction { }
  public static class Random { public static float Range(float a, float b) { return a; } } public partial struct Color { public static Color HSVToRGB(float h, float s, float v) { return new Color(); } }
  public class Event { public EventType type { get; set; } } public class ExitGUIException : Exception { public ExitGUIException(string s) { } }
  public class Font : Object { public int fontSize { get { return 0; } } public void RequestCharactersInTexture(string s, int size, FontStyle style) { } }
  public struct CharacterInfo { public int index; public Rect uv; public Rect vert; public float width; public int size; public FontStyle style; public bool flipped; }
  public class Cubemap : Texture { }
  public static class GUIUtility { public static Vector2 GUIToScreenPoint(Vector2 p) { return p; } } public class GUISettings { }
  public static class Graphics { public static void CopyTexture(Texture a, int ae, int am, Texture b, int be, int bm) { } public static void DrawTexture(Rect r, Texture t, Rect from, int l, int rr, int tt, int bb, Color c, Material m, int pass) { } public static void Blit(Texture a, RenderTexture b) { } public static void Blit(Texture a, RenderTexture b, Material m) { } }
  public partial class Mesh { public void SetVertices(List<Vector3> v) { } public void SetSizedArrayForChannel(Rendering.VertexAttribute a, Rendering.VertexAttributeFormat f, int d, Array v, int n, int from, int len, Rendering.MeshUpdateFlags g) { } public void SetUVs(int n, List<Vector2> v) { } public Color32[] colors32 { get { return null; } set { } } public int vertexCount { get { return 0; } } public int[] GetTriangles(int part) { return null; } public int[] GetIndices(int part) { return null; } public void SetIndices(int[] i, MeshTopology t, int part, bool bounds, int first) { } public void CombineMeshesImpl(CombineInstance[] c, bool merge, bool place, bool light) { } }
  public static partial class GL { public static void LoadProjectionMatrix(Matrix4x4 m) { } }
  public static partial class GUI { public static void BeginGroup(Rect r, GUIContent c, GUIStyle s) { } public static string TextArea(Rect r, string t, GUIStyle s) { return t; } }
  public static partial class GUILayout
  {
    public static void BeginArea(Rect r, GUIContent c, GUIStyle s) { } public static string TextArea(string t, GUIStyle s, params GUILayoutOption[] o) { return t; } public static Vector2 BeginScrollView(Vector2 p, bool h, bool w, GUIStyle a, GUIStyle b, GUIStyle c, params GUILayoutOption[] o) { return p; }
    public static void BeginVertical(GUIContent c, GUIStyle s, params GUILayoutOption[] o) { } public static void Box(GUIContent c, GUIStyle s, params GUILayoutOption[] o) { } public static int SelectionGrid(int n, GUIContent[] c, int x, GUIStyle s, params GUILayoutOption[] o) { return n; } public static string TextField(string t, GUIStyle s, params GUILayoutOption[] o) { return t; }
  }
  public partial class Camera { public RenderTexture targetTexture { get; set; } public void Render() { } public float aspect { get; set; } }
  public partial class Material { public Color GetColor(int n) { return new Color(); } public Vector4 GetVector(int n) { return new Vector4(); } public void SetFloat(int n, float v) { } public string[] shaderKeywords { get; set; } }
  public partial class GameObject { public int layer { get; set; } public void SetActive(bool v) { } public void SendMessage(string n, object v, SendMessageOptions o) { } public Component GetComponentInChildren(Type t, bool off) { return null; } public Transform transform { get { return null; } } }
  public partial class AudioSource { public AudioClip clip { get; set; } public float time { get; set; } public float volume { get; set; } public float spatialBlend { set { } } }
  public partial class AudioClip { public int samples { get { return 0; } } public float length { get { return 0; } } }
  public partial class RenderTexture { public static RenderTexture GetTemporary(int w, int h, int d, RenderTextureFormat f) { return null; } public static void ReleaseTemporary(RenderTexture t) { } public RenderTextureFormat format { get { return 0; } } }
  public partial class Texture { public int width { get { return 0; } } public int height { get { return 0; } } }
  public partial struct Quaternion { public static Quaternion LookRotation(Vector3 f, Vector3 u) { return new Quaternion(); } } public partial class Transform { public Vector3 localScale { get; set; } }
  public partial struct Rect { public Rect(float x, float y, float w, float h) { } }
  public partial struct Bounds { public Vector3 min { get { return new Vector3(); } } public Vector3 max { get { return new Vector3(); } } }
  public partial class GUIStyle { public RectOffset padding { get { return null; } } } public class RectOffset { public int horizontal { get { return 0; } } public int vertical { get { return 0; } } }
  public struct AnimatorStateInfo { } public class Animator : Behaviour { }
}
public class Part : UnityEngine.MonoBehaviour { }
namespace UnityEngine {
  public enum TextureFormat { DXT1 = 10, DXT5 = 12 }
  public partial class Texture2D { public Texture2D(int w, int h, TextureFormat f, bool mips) { } public void LoadRawTextureData(byte[] data) { } public void Apply(bool mips, bool done) { } }
}
public class KSPUtil { public static string ApplicationRootPath { get { return null; } } }
namespace UnityEngine { public partial class ParticleSystem { public void SetParticles(Particle[] all, int n) { } } }
