// SoundBooster.js
// EaglerForge New ModAPI Example
// Adds a /soundboost <value> command to multiply all game sounds.

ModAPI.addEventListener("load", () => {
    let gainMultiplier = 1.0;

    // Patch Minecraft's sound system (uses WebAudio in new EaglerForge)
    const origSetVolume = ModAPI.mc.getSoundSystem().setVolume;
    ModAPI.mc.getSoundSystem().setVolume = function (sound, volume) {
        // Apply multiplier
        return origSetVolume.call(this, sound, volume * gainMultiplier);
    };

    // Register /soundboost command
    ModAPI.addCommand("soundboost", (args) => {
        if (args.length === 0) {
            ModAPI.chat.print(`§eCurrent sound multiplier: §b${gainMultiplier}`);
            return;
        }
        const val = parseFloat(args[0]);
        if (isNaN(val) || val <= 0) {
            ModAPI.chat.print("§cUsage: /soundboost <number greater than 0>");
            return;
        }
        gainMultiplier = val;
        ModAPI.chat.print(`§aSound boost set to x${gainMultiplier}`);
    });
});
