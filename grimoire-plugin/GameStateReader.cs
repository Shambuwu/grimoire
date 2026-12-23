using System;
using System.Collections;
using System.Collections.Generic;
using System.Globalization;
using System.Linq;
using System.Reflection;
using System.Text;

namespace Grimoire.Plugin;

internal sealed class GameStateReader
{
    private const string Source = "bepinex-main-thread";
    private long _sequence;

    public string Capture()
    {
        var warnings = new List<string>();
        var dataType = FindType("TheBazaar.Data");
        var gameDetected = dataType != null;
        var currentState = dataType == null ? null : ReadStatic(dataType, "CurrentState");
        var run = dataType == null ? null : ReadStatic(dataType, "Run");
        var player = run == null ? null : Read(run, "Player");
        var hasActiveRun = dataType != null
            ? ReadStaticBoolean(dataType, "HasActiveRun") ?? run != null
            : false;
        var inCombat = dataType != null && (ReadStaticBoolean(dataType, "IsInCombat") ?? false);

        var phase = Read(currentState, "StateName")?.ToString()
            ?? currentState?.GetType().Name;
        if (inCombat)
            phase = "Combat";
        if (!gameDetected)
            warnings.Add("TheBazaar.Data is not loaded yet.");
        else if (!hasActiveRun)
            warnings.Add("The game is loaded but no active run is exposed.");

        var hero = hasActiveRun && player != null
            ? CanonicalHero(Read(player, "Hero")?.ToString())
            : null;
        var day = hasActiveRun ? ReadInt(run, "Day") : null;
        var wins = hasActiveRun ? ReadInt(run, "Victories") : null;
        var health = hasActiveRun && player != null ? ReadAttribute(player, "Health") : null;
        var maxHealth = hasActiveRun && player != null ? ReadAttribute(player, "HealthMax") : null;
        var gold = hasActiveRun && player != null ? ReadAttribute(player, "Gold") : null;

        var board = hasActiveRun && player != null
            ? ReadInventory(Read(player, "Hand"), "board", warnings)
            : InventoryRead.Missing();
        var stash = hasActiveRun && player != null
            ? ReadInventory(Read(player, "Stash"), "stash", warnings)
            : InventoryRead.Missing();
        var shop = hasActiveRun && dataType != null
            ? ReadShop(dataType, currentState, warnings)
            : InventoryRead.Missing();

        var now = DateTime.UtcNow.ToString("yyyy-MM-dd'T'HH:mm:ss.fff'Z'", CultureInfo.InvariantCulture);
        var sb = new StringBuilder(2048);
        sb.Append('{');
        sb.Append("\"schemaVersion\":1,\"kind\":\"snapshot\",\"sequence\":")
          .Append(++_sequence)
          .Append(",\"capturedAt\":").Append(Quote(now));
        sb.Append(",\"game\":{\"detected\":").Append(gameDetected ? "true" : "false")
          .Append(",\"phase\":").Append(ObservedString(phase, phase != null, !gameDetected));
        sb.Append('}');
        sb.Append(",\"run\":{");
        sb.Append("\"hero\":").Append(ObservedString(hero, hero != null, !hasActiveRun));
        sb.Append(",\"day\":").Append(ObservedInt(day, hasActiveRun));
        sb.Append(",\"gold\":").Append(ObservedInt(gold, hasActiveRun && player != null));
        sb.Append(",\"health\":").Append(ObservedInt(health, hasActiveRun && player != null));
        sb.Append(",\"maxHealth\":").Append(ObservedInt(maxHealth, hasActiveRun && player != null));
        sb.Append(",\"wins\":").Append(ObservedInt(wins, hasActiveRun));
        sb.Append('}');
        sb.Append(",\"items\":{");
        sb.Append("\"board\":").Append(ObservedItems(board));
        sb.Append(",\"stash\":").Append(ObservedItems(stash));
        sb.Append(",\"shop\":").Append(ObservedItems(shop));
        sb.Append('}');
        sb.Append(",\"diagnostics\":{\"adapter\":\"grimoire-reflection-v1\",\"warnings\":")
          .Append(JsonArray(warnings.Distinct().Take(8).Select(Quote)));
        sb.Append("}}");
        return sb.ToString();
    }

    private static Type? FindType(string fullName)
    {
        foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
        {
            try
            {
                var type = assembly.GetType(fullName, false, false);
                if (type != null)
                    return type;
            }
            catch
            {
                // A partially loaded assembly must not break game-state capture.
            }
        }
        return null;
    }

    private static Type? FindTypeBySimpleName(string simpleName)
    {
        foreach (var assembly in AppDomain.CurrentDomain.GetAssemblies())
        {
            try
            {
                var type = assembly.GetTypes().FirstOrDefault(candidate => candidate.Name == simpleName);
                if (type != null)
                    return type;
            }
            catch (ReflectionTypeLoadException exception)
            {
                var type = exception.Types.FirstOrDefault(candidate => candidate?.Name == simpleName);
                if (type != null)
                    return type;
            }
            catch
            {
                // Ignore assemblies that cannot enumerate their types.
            }
        }
        return null;
    }

    private static object? ReadStatic(Type? type, string name)
    {
        if (type == null)
            return null;
        return ReadMember(type, null, name);
    }

    private static bool? ReadStaticBoolean(Type type, string name)
    {
        var value = ReadStatic(type, name);
        if (value == null)
            return null;
        try { return Convert.ToBoolean(value, CultureInfo.InvariantCulture); }
        catch { return null; }
    }

    private static object? Read(object? target, string name)
    {
        return target == null ? null : ReadMember(target.GetType(), target, name);
    }

    private static object? ReadMember(Type type, object? target, string name)
    {
        const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic |
            BindingFlags.Instance | BindingFlags.Static | BindingFlags.FlattenHierarchy;
        try
        {
            var property = type.GetProperty(name, flags);
            if (property != null && property.GetIndexParameters().Length == 0)
                return property.GetValue(target, null);
            var field = type.GetField(name, flags);
            if (field != null)
                return field.GetValue(target);
        }
        catch
        {
            // Fields can be absent or guarded in newer game builds.
        }
        return null;
    }

    private static int? ReadInt(object? target, string member)
    {
        var value = Read(target, member);
        if (value == null)
            return null;
        try { return Convert.ToInt32(value, CultureInfo.InvariantCulture); }
        catch { return null; }
    }

    private static int? ReadAttribute(object player, string attributeName)
    {
        var enumType = FindType("BazaarGameShared.Domain.Core.Types.EPlayerAttributeType");
        if (enumType == null || !enumType.IsEnum)
            return null;

        object attribute;
        try { attribute = Enum.Parse(enumType, attributeName, true); }
        catch { return null; }

        const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
        var method = player.GetType().GetMethods(flags).FirstOrDefault(candidate =>
        {
            if (candidate.Name != "GetAttributeValue")
                return false;
            var parameters = candidate.GetParameters();
            return parameters.Length == 1 && parameters[0].ParameterType == enumType;
        });
        if (method == null)
            return null;

        try
        {
            var value = method.Invoke(player, new[] { attribute });
            return value == null ? null : Convert.ToInt32(value, CultureInfo.InvariantCulture);
        }
        catch { return null; }
    }

    private static string? CanonicalHero(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
            return null;
        var key = new string(value.Where(char.IsLetterOrDigit).ToArray()).ToLowerInvariant();
        switch (key)
        {
            case "vanessa": return "Vanessa";
            case "pygmalien": return "Pygmalien";
            case "dooley": return "Dooley";
            case "mak": return "Mak";
            case "jules": return "Jules";
            case "karnok": return "Karnok";
            case "stelle": return "Stelle";
            case "thedragon":
            case "thedragons": return "TheDragons";
            default: return value.Trim();
        }
    }

    private static InventoryRead ReadInventory(object? inventory, string location, List<string> warnings)
    {
        if (inventory == null)
            return InventoryRead.Unavailable();
        var container = Read(inventory, "Container");
        if (container == null)
        {
            warnings.Add(location + " container is not available.");
            return InventoryRead.Unavailable();
        }

        const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
        var method = container.GetType().GetMethods(flags).FirstOrDefault(candidate =>
            candidate.Name == "GetCardsAndSockets" && candidate.GetParameters().Length == 0);
        if (method == null)
        {
            warnings.Add(location + " card container API was not found.");
            return InventoryRead.Unavailable();
        }

        try
        {
            var result = method.Invoke(container, null) as IEnumerable;
            if (result == null)
            {
                warnings.Add(location + " card container did not return an enumerable result.");
                return InventoryRead.Unavailable();
            }

            var cards = new List<CardRead>();
            foreach (var pair in result)
            {
                var card = Read(pair, "Item1") ?? Read(pair, "Key") ?? Read(pair, "Card");
                if (card == null)
                {
                    warnings.Add(location + " card entry could not be resolved.");
                    return InventoryRead.Unavailable();
                }
                if (!IsItemCard(card))
                    continue;
                var socketValue = Read(pair, "Item2") ?? Read(pair, "Value");
                var socket = ToNullableInt(socketValue);
                var captured = ReadCard(card!, location, socket);
                if (captured == null)
                {
                    warnings.Add(location + " item identity could not be read.");
                    return InventoryRead.Unavailable();
                }
                cards.Add(captured);
            }
            return InventoryRead.FromAvailable(cards);
        }
        catch (Exception exception)
        {
            warnings.Add(location + " read failed: " + exception.GetType().Name);
            return InventoryRead.Unavailable();
        }
    }

    private static InventoryRead ReadShop(Type dataType, object? currentState, List<string> warnings)
    {
        var selectionSet = Read(currentState, "SelectionSet");
        var entities = ReadStatic(dataType, "Entities");
        if (!(selectionSet is IEnumerable selections) || entities == null)
            return InventoryRead.Unavailable();

        var cards = new List<CardRead>();
        var instanceIdType = FindType("BazaarGameShared.Domain.Core.InstanceId")
            ?? FindTypeBySimpleName("InstanceId");
        var tryParse = instanceIdType?.GetMethods(BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Static)
            .FirstOrDefault(method =>
            {
                if (method.Name != "TryParse")
                    return false;
                var parameters = method.GetParameters();
                return parameters.Length == 1 && parameters[0].ParameterType == typeof(string);
            });

        if (tryParse == null)
        {
            warnings.Add("Game InstanceId parser was not found; shop items are unavailable.");
            return InventoryRead.Unavailable();
        }

        foreach (var entry in selections)
        {
            if (entry == null)
            {
                warnings.Add("Shop selection entry could not be resolved.");
                return InventoryRead.Unavailable();
            }
            try
            {
                var instanceId = tryParse.Invoke(null, new object?[] { entry.ToString() });
                if (instanceId == null)
                {
                    warnings.Add("Shop selection identity could not be read.");
                    return InventoryRead.Unavailable();
                }
                var entity = TryGetEntity(entities, instanceId);
                if (entity == null)
                {
                    warnings.Add("Shop selection entity could not be resolved.");
                    return InventoryRead.Unavailable();
                }
                if (!IsItemCard(entity))
                    continue;
                var captured = ReadCard(entity!, "shop", null);
                if (captured == null)
                {
                    warnings.Add("Shop item identity could not be read.");
                    return InventoryRead.Unavailable();
                }
                cards.Add(captured);
            }
            catch
            {
                warnings.Add("Shop selection item could not be read.");
                return InventoryRead.Unavailable();
            }
        }
        return InventoryRead.FromAvailable(cards);
    }

    private static object? TryGetEntity(object entities, object key)
    {
        if (entities is IDictionary dictionary)
        {
            try { return dictionary.Contains(key) ? dictionary[key] : null; }
            catch { return null; }
        }

        const BindingFlags flags = BindingFlags.Public | BindingFlags.NonPublic | BindingFlags.Instance;
        var method = entities.GetType().GetMethods(flags).FirstOrDefault(candidate =>
        {
            if (candidate.Name != "TryGetValue")
                return false;
            var parameters = candidate.GetParameters();
            return parameters.Length == 2 && parameters[1].IsOut;
        });
        if (method == null)
            return null;
        try
        {
            var arguments = new object?[] { key, null };
            return (bool)(method.Invoke(entities, arguments) ?? false) ? arguments[1] : null;
        }
        catch { return null; }
    }

    private static bool IsItemCard(object? card)
    {
        for (var type = card?.GetType(); type != null; type = type.BaseType)
            if (type.Name == "ItemCard")
                return true;
        return false;
    }

    private static CardRead? ReadCard(object card, string location, int? socket)
    {
        var rawTemplate = Read(card, "TemplateId")?.ToString();
        if (string.IsNullOrWhiteSpace(rawTemplate) || !Guid.TryParse(rawTemplate, out var templateId))
            return null;
        var rawInstance = Read(card, "InstanceId");
        var instance = Read(rawInstance, "Value")?.ToString() ?? rawInstance?.ToString();
        if (string.IsNullOrWhiteSpace(instance))
            return null;
        var sizeText = Read(card, "Size")?.ToString();
        var size = SizeNumber(sizeText);
        var tier = Read(card, "Tier")?.ToString();
        var enchantment = Read(card, "Enchantment")?.ToString();
        return new CardRead(instance, templateId.ToString("D").ToLowerInvariant(), size, tier,
            string.IsNullOrWhiteSpace(enchantment) ? null : enchantment, location, socket);
    }

    private static int? SizeNumber(string? size)
    {
        switch ((size ?? "").Trim().ToLowerInvariant())
        {
            case "small": return 1;
            case "medium": return 2;
            case "large": return 3;
            default:
                if (int.TryParse(size, NumberStyles.Integer, CultureInfo.InvariantCulture, out var value) &&
                    value >= 1 && value <= 3)
                    return value;
                return null;
        }
    }

    private static int? ToNullableInt(object? value)
    {
        if (value == null)
            return null;
        try { return Convert.ToInt32(value, CultureInfo.InvariantCulture); }
        catch { return null; }
    }

    private static string ObservedString(string? value, bool available, bool notObserved = false)
    {
        var availability = value != null ? "available" : (notObserved ? "not-observed" : "unavailable");
        return "{\"value\":" + (value == null ? "null" : Quote(value)) +
            ",\"availability\":" + Quote(availability) + ",\"source\":" + Quote(Source) + "}";
    }

    private static string ObservedInt(int? value, bool observed)
    {
        var availability = value.HasValue ? "available" : (observed ? "unavailable" : "not-observed");
        return "{\"value\":" + (value.HasValue ? value.Value.ToString(CultureInfo.InvariantCulture) : "null") +
            ",\"availability\":" + Quote(availability) + ",\"source\":" + Quote(Source) + "}";
    }

    private static string ObservedItems(InventoryRead result)
    {
        var availability = result.Available ? "available" : (result.NotObserved ? "not-observed" : "unavailable");
        var values = result.Available ? JsonArray(result.Items.Select(item => item.ToJson())) : "null";
        return "{\"value\":" + values + ",\"availability\":" + Quote(availability) +
            ",\"source\":" + Quote(Source) + "}";
    }

    private static string JsonArray(IEnumerable<string> values)
    {
        return "[" + string.Join(",", values) + "]";
    }

    private static string Quote(string value)
    {
        var sb = new StringBuilder(value.Length + 2);
        sb.Append('"');
        foreach (var character in value)
        {
            switch (character)
            {
                case '"': sb.Append("\\\""); break;
                case '\\': sb.Append("\\\\"); break;
                case '\b': sb.Append("\\b"); break;
                case '\f': sb.Append("\\f"); break;
                case '\n': sb.Append("\\n"); break;
                case '\r': sb.Append("\\r"); break;
                case '\t': sb.Append("\\t"); break;
                default:
                    if (character < 0x20)
                        sb.Append("\\u").Append(((int)character).ToString("x4", CultureInfo.InvariantCulture));
                    else
                        sb.Append(character);
                    break;
            }
        }
        return sb.Append('"').ToString();
    }

    private sealed class CardRead
    {
        public CardRead(string instanceId, string definitionId, int? size, string? tier,
            string? enchantment, string location, int? slotIndex)
        {
            InstanceId = instanceId;
            DefinitionId = definitionId;
            Size = size;
            Tier = tier;
            Enchantment = enchantment;
            Location = location;
            SlotIndex = slotIndex;
        }

        private string InstanceId { get; }
        private string DefinitionId { get; }
        private int? Size { get; }
        private string? Tier { get; }
        private string? Enchantment { get; }
        private string Location { get; }
        private int? SlotIndex { get; }

        public string ToJson()
        {
            return "{\"instanceId\":" + Quote(InstanceId) +
                ",\"definitionId\":" + Quote(DefinitionId) +
                ",\"name\":" + Quote(DefinitionId) +
                ",\"size\":" + (Size.HasValue ? Size.Value.ToString(CultureInfo.InvariantCulture) : "null") +
                ",\"tier\":" + (Tier == null ? "null" : Quote(Tier)) +
                ",\"enchantment\":" + (Enchantment == null ? "null" : Quote(Enchantment)) +
                ",\"location\":" + Quote(Location) +
                ",\"slotIndex\":" + (SlotIndex.HasValue ? SlotIndex.Value.ToString(CultureInfo.InvariantCulture) : "null") +
                "}";
        }
    }

    private sealed class InventoryRead
    {
        public bool Available { get; private set; }
        public bool NotObserved { get; private set; }
        public List<CardRead> Items { get; private set; } = new List<CardRead>();

        public static InventoryRead FromAvailable(List<CardRead> items) =>
            new InventoryRead { Available = true, Items = items };
        public static InventoryRead Unavailable() => new InventoryRead();
        public static InventoryRead Missing() => new InventoryRead { NotObserved = true };
    }
}
