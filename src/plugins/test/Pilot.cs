// For testing other plugins: does what the file /pilot.txt says, one order per line, and answers in /pilot-log.txt.
//   new <save>                     a new sandbox game
//   fly <craft file> [site]        to the launch pad or runway
//   scene <name>                   EDITOR, SPACECENTER, ...
//   parts                          the parts of the ship and their modules
//   get <module> <field>           reads from the first such module, "set" writes, "all" reads from every one
//   event|action|call <module> <name>
using System; using System.Collections.Generic; using System.IO; using System.Reflection; using UnityEngine;

[KSPAddon(KSPAddon.Startup.MainMenu, true)]
public class Pilot : MonoBehaviour
{
    const BindingFlags All = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance | BindingFlags.Static;
    float next;
    void Awake() { DontDestroyOnLoad(gameObject); Say("ready"); }
    void Update()
    {
        if (Time.realtimeSinceStartup < next) return; next = Time.realtimeSinceStartup + 0.3f;
        if (!File.Exists("/pilot.txt")) return;
        string[] orders = File.ReadAllText("/pilot.txt").Split('\n'); File.Delete("/pilot.txt");
        foreach (string o in orders) if (o.Length > 0) try { Say(o + " -> " + Do(o.Split('|'))); } catch (Exception e) { Say(o + " -> " + e.GetType().Name + ": " + e.Message); }
    }
    static void Say(string s) { Debug.Log("[Pilot] " + s); File.AppendAllText("/pilot-log.txt", s + "\n"); }
    static List<PartModule> Find(string name)
    {
        List<PartModule> found = new List<PartModule>();
        foreach (Part p in FlightGlobals.ActiveVessel.parts) for (int i = 0; i < p.Modules.Count; i++) if (p.Modules[i].moduleName == name) found.Add(p.Modules[i]);
        if (found.Count == 0) throw new Exception("no module " + name); return found;
    }
    static FieldInfo Field(PartModule m, string n) { for (Type t = m.GetType(); t != null; t = t.BaseType) { FieldInfo f = t.GetField(n, All); if (f != null) return f; } throw new Exception("no field " + n); }
    static string Do(string[] o)
    {
        switch (o[0])
        {
            case "new":
                HighLogic.SaveFolder = o[1]; HighLogic.CurrentGame = GamePersistence.CreateNewGame(o[1], Game.Modes.SANDBOX, GameParameters.GetDefaultParameters(Game.Modes.SANDBOX, GameParameters.Preset.Easy), "Squad/Flags/default", GameScenes.SPACECENTER, EditorFacility.VAB);
                return "saved " + GamePersistence.SaveGame("persistent", o[1], SaveMode.OVERWRITE);
            case "fly": FlightDriver.StartWithNewLaunch(o[1], "Squad/Flags/default", o.Length > 2 ? o[2] : "LaunchPad", VesselCrewManifest.FromConfigNode(ConfigNode.Load(o[1]))); return "ok";
            case "scene": HighLogic.LoadScene((GameScenes)Enum.Parse(typeof(GameScenes), o[1])); return "ok";
            case "parts": { string s = ""; foreach (Part p in FlightGlobals.ActiveVessel.parts) { s += "\n  " + p.partInfo.name + ":"; for (int i = 0; i < p.Modules.Count; i++) s += " " + p.Modules[i].moduleName; } return s; }
            case "get": { PartModule m = Find(o[1])[0]; object v = Field(m, o[2]).GetValue(m); return v == null ? "null" : v.ToString(); }
            case "all": { string s = ""; foreach (PartModule m in Find(o[1])) { object v = Field(m, o[2]).GetValue(m); s += " " + (v == null ? "null" : v.ToString()); } return s; }
            case "set": { PartModule m = Find(o[1])[0]; FieldInfo f = Field(m, o[2]); f.SetValue(m, f.FieldType.IsEnum ? Enum.Parse(f.FieldType, o[3]) : Convert.ChangeType(o[3], f.FieldType)); return "ok"; }
            case "event": { int n = 0; foreach (PartModule m in Find(o[1])) { m.Events[o[2]].Invoke(); n++; } return n + " times"; }
            case "action": { int n = 0; foreach (PartModule m in Find(o[1])) { m.Actions[o[2]].Invoke(new KSPActionParam(KSPActionGroup.None, KSPActionType.Activate)); n++; } return n + " times"; }
            case "call": { PartModule m = Find(o[1])[0]; object v = m.GetType().GetMethod(o[2], All, null, Type.EmptyTypes, null).Invoke(m, null); return v == null ? "null" : v.ToString(); }
        }
        return "what?";
    }
}
