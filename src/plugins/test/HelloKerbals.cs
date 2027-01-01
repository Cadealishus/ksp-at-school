// The smallest plugin that uses what real mods use.
using System.Collections; using System.Linq; using UnityEngine;
[assembly: KSPAssembly("HelloKerbals", 1, 2)] [assembly: System.Reflection.AssemblyVersion("1.2.3.4")]

[KSPAddon(KSPAddon.Startup.MainMenu, true)]
public class HelloMenu : MonoBehaviour
{
    Rect window = new Rect(40, 60, 330, 10); int clicks; string wave = ""; float born;
    void Awake() { Debug.Log("[Hello] awake in the main menu, my file is " + System.Reflection.Assembly.GetExecutingAssembly().Location + ", version " + System.Diagnostics.FileVersionInfo.GetVersionInfo(System.Reflection.Assembly.GetExecutingAssembly().Location).FileVersion); }
    void Start() { born = Time.time; Debug.Log("[Hello] " + PartLoader.LoadedPartsList.Count(p => p.title.Contains("Engine")) + " engines are loaded"); StartCoroutine(Wave()); }
    IEnumerator Wave() { for (int i = 0; i < 3; i++) { yield return new WaitForSeconds(0.2f); wave += "~"; Debug.Log("[Hello] wave " + wave); } yield return null; Vector3 v = Quaternion.AngleAxis(90, Vector3.up) * new Vector3(1, 0, 0) * 2f; Debug.Log("[Hello] vector " + v + " " + v.magnitude.ToString("F2")); }
    void OnGUI() { GUI.skin = HighLogic.Skin; window = GUILayout.Window(7231, window, Draw, "A real C# plugin"); }
    void Draw(int id) { GUILayout.Label("Hello from a .dll, running in your browser."); GUILayout.Label("Alive for " + (Time.time - born).ToString("F1") + " s, clicked " + clicks + " times"); if (GUILayout.Button("Click me")) { clicks++; Debug.Log("[Hello] clicked " + clicks); } GUI.DragWindow(); }
}

// A page of its own in the difficulty settings.
public class HelloSettings : GameParameters.CustomParameterNode
{
    [GameParameters.CustomParameterUI("Say hello")] public bool hello = true;
    public override string Title { get { return "Hello title"; } } public override string DisplaySection { get { return "Hello"; } } public override string Section { get { return "HelloKerbals"; } }
    public override int SectionOrder { get { return 3; } } public override GameParameters.GameMode GameMode { get { return GameParameters.GameMode.ANY; } } public override bool HasPresets { get { return false; } }
}

public class ModuleHello : PartModule
{
    [KSPField] public float strength = 1f;
    [KSPField(isPersistant = true, guiActive = true, guiActiveEditor = true, guiName = "Hello count", guiFormat = "F0")] public float count = 0f;
    [KSPEvent(guiActive = true, guiActiveEditor = true, guiName = "Say hello")] public void Hello() { count += strength; Debug.Log("[Hello] part says hello, count " + count); ScreenMessages.PostScreenMessage("Hello from " + part.partInfo.title, 3f, ScreenMessageStyle.UPPER_CENTER); }
    [KSPAction("Say hello")] public void HelloAction(KSPActionParam p) { Hello(); }
    public override void OnStart(StartState state) { Debug.Log("[Hello] part module started, strength " + strength + ", state " + state); }
    public override string GetInfo() { return "Says hello " + strength + " at a time"; }
}
