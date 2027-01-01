// Just enough of Unity's names to compile the test plugin. Nothing in here runs: inside the game the real ones are used.
using System; using System.Collections;
namespace UnityEngine {
  public class Object { public string name { get; set; } public static void DontDestroyOnLoad(Object o) { } public static void Destroy(Object o) { } public static bool operator ==(Object a, Object b) { return false; } public static bool operator !=(Object a, Object b) { return false; } public override bool Equals(object o) { return false; } public override int GetHashCode() { return 0; } }
  public class Component : Object { public Transform transform { get { return null; } } public GameObject gameObject { get { return null; } } public T GetComponent<T>() { return default(T); } }
  public class Transform : Component { public Vector3 position { get; set; } public Quaternion rotation { get; set; } }
  public class Behaviour : Component { public bool enabled { get; set; } }
  public class MonoBehaviour : Behaviour { public Coroutine StartCoroutine(IEnumerator r) { return null; } }
  public class YieldInstruction { } public class Coroutine : YieldInstruction { } public class WaitForSeconds : YieldInstruction { public WaitForSeconds(float s) { } }
  public class GameObject : Object { public GameObject(string n) { } public T AddComponent<T>() where T : Component { return null; } public Transform transform { get { return null; } } }
  public struct Vector3 { public float x, y, z; public Vector3(float x, float y, float z) { this.x = x; this.y = y; this.z = z; } public float magnitude { get { return 0; } } public static Vector3 operator +(Vector3 a, Vector3 b) { return a; } public static Vector3 operator *(Vector3 a, float b) { return a; } public static Vector3 Cross(Vector3 a, Vector3 b) { return a; } public static Vector3 up { get { return new Vector3(); } } }
  public struct Quaternion { public float x, y, z, w; public static Quaternion AngleAxis(float a, Vector3 b) { return new Quaternion(); } public static Vector3 operator *(Quaternion q, Vector3 v) { return v; } }
  public struct Rect { public Rect(float x, float y, float w, float h) : this() { } public float width { get; set; } public float x { get; set; } public float y { get; set; } }
  public struct Color { public float r, g, b, a; public static Color green { get { return new Color(); } } }
  public static class Time { public static float realtimeSinceStartup { get { return 0; } } public static float time { get { return 0; } } public static int frameCount { get { return 0; } } public static float deltaTime { get { return 0; } } }
  public static class Debug { public static void Log(object o) { } public static void LogError(object o) { } }
  public static class Mathf { public static float Lerp(float a, float b, float t) { return 0; } public static float Clamp01(float a) { return 0; } }
  public class GUIStyle { } public class GUISkin : Object { public GUIStyle window { get; set; } } public class GUILayoutOption { }
  public static class GUI { public delegate void WindowFunction(int id); public static GUISkin skin { get; set; } public static Color color { get; set; } public static void DragWindow() { } }
  public static class GUILayout { public static Rect Window(int id, Rect r, GUI.WindowFunction f, string t, params GUILayoutOption[] o) { return r; } public static void Label(string t, params GUILayoutOption[] o) { } public static bool Button(string t, params GUILayoutOption[] o) { return false; } public static void BeginHorizontal(params GUILayoutOption[] o) { } public static void EndHorizontal() { } public static GUILayoutOption Width(float w) { return null; } }
}
