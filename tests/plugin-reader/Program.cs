using System.Collections;
using System.Text.Json;
using Grimoire.Plugin;
using TheBazaar;

// Synthetic types expose only the reflected members the production reader consumes.
// This does not claim that a real game build has these exact runtime shapes.
var good = new ItemCard { TemplateId = "12345678-1234-1234-1234-123456789abc", InstanceId = "good" };
var bad = new ItemCard { TemplateId = "not-a-guid", InstanceId = "bad" };
var reader = new GameStateReader();
Data.Run.Player.Hand.Container.Result = new object[] { Tuple.Create(good, 0) };
Data.Run.Player.Stash.Container.Result = Array.Empty<object>();
Data.CurrentState.SelectionSet = new[] { "good" };
Data.Entities["good"] = good;
using (var capture = JsonDocument.Parse(reader.Capture()))
{
    Check(capture, "board", "available", 1);
    Check(capture, "stash", "available", 0);
    Check(capture, "shop", "available", 1);
    var gold = capture.RootElement.GetProperty("run").GetProperty("gold");
    if (gold.GetProperty("availability").GetString() != "available" || gold.GetProperty("value").GetInt32() != 0)
        throw new Exception("A real zero must remain available.");
}
Data.Run.Player.Hand.Container.Result = null;
Data.CurrentState.SelectionSet = new[] { "good", "missing" };
using (var capture = JsonDocument.Parse(reader.Capture()))
{
    Check(capture, "board", "unavailable");
    Check(capture, "shop", "unavailable");
    var warnings = capture.RootElement.GetProperty("diagnostics").GetProperty("warnings")
        .EnumerateArray().Select(warning => warning.GetString()).ToArray();
    if (!warnings.Contains("board card container did not return an enumerable result.") ||
        !warnings.Contains("Shop selection entity could not be resolved."))
        throw new Exception("Reader warnings must be valid JSON strings and preserve the cause.");
}
Data.Run.Player.Hand.Container.Result = new object[] { Tuple.Create(good, 0), Tuple.Create(bad, 1) };
Data.CurrentState.SelectionSet = new[] { "good", "bad" };
Data.Entities["bad"] = bad;
using (var capture = JsonDocument.Parse(reader.Capture()))
{
    Check(capture, "board", "unavailable");
    Check(capture, "shop", "unavailable");
}
Data.Run.Player.Hand.Container.Result = new object[] { new object() };
Data.CurrentState.SelectionSet = Array.Empty<string>();
using (var capture = JsonDocument.Parse(reader.Capture()))
{
    Check(capture, "board", "unavailable");
    Check(capture, "shop", "available", 0);
}
Data.HasActiveRun = false;
using (var capture = JsonDocument.Parse(reader.Capture()))
{
    Check(capture, "board", "not-observed");
    Check(capture, "stash", "not-observed");
    Check(capture, "shop", "not-observed");
}
Console.WriteLine("Synthetic plugin reader availability regression cases passed.");

static void Check(JsonDocument capture, string location, string availability, int count = -1)
{
    var field = capture.RootElement.GetProperty("items").GetProperty(location);
    if (field.GetProperty("availability").GetString() != availability)
        throw new Exception($"Expected {location} {availability}: {field}");
    var value = field.GetProperty("value");
    if (availability == "available" ? value.GetArrayLength() != count : value.ValueKind != JsonValueKind.Null)
        throw new Exception($"Unexpected inventory value: {field}");
}

namespace TheBazaar
{
    public static class Data
    {
        public static bool HasActiveRun = true;
        public static RunFixture Run = new();
        public static StateFixture CurrentState = new();
        public static Dictionary<string, object> Entities = new();
    }
    public class RunFixture { public PlayerFixture Player = new(); }
    public class PlayerFixture
    {
        public string Hero = "Vanessa";
        public InventoryFixture Hand = new();
        public InventoryFixture Stash = new();
        public int GetAttributeValue(BazaarGameShared.Domain.Core.Types.EPlayerAttributeType type) => 0;
    }
    public class InventoryFixture { public ContainerFixture Container = new(); }
    public class ContainerFixture { public IEnumerable? Result; public IEnumerable? GetCardsAndSockets() => Result; }
    public class StateFixture { public string[] SelectionSet = Array.Empty<string>(); }
    public class ItemCard { public string TemplateId = ""; public string InstanceId = ""; }
}
namespace BazaarGameShared.Domain.Core
{
    public class InstanceId { public static string? TryParse(string value) => string.IsNullOrEmpty(value) ? null : value; }
}
namespace BazaarGameShared.Domain.Core.Types
{
    public enum EPlayerAttributeType { Gold, Health, HealthMax }
}
