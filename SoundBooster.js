ModAPI.addEventListener("load", () => {
    // Define the volume multiplier
    const volumeMultiplier = 2.0; // Adjust this value as needed

    // Patch the playSound method
    const originalPlaySound = Minecraft.soundSystem.playSound;
    Minecraft.soundSystem.playSound = function(sound, volume, pitch, x, y, z) {
        // Apply the volume multiplier
        volume *= volumeMultiplier;
        // Ensure volume stays within the 0.0 to 1.0 range
        volume = Math.min(1.0, Math.max(0.0, volume));
        // Call the original playSound method with modified volume
        originalPlaySound.call(this, sound, volume, pitch, x, y, z);
    };

    // Patch the setVolume method
    const originalSetVolume = Minecraft.soundManager.setVolume;
    Minecraft.soundManager.setVolume = function(volume) {
        // Apply the volume multiplier
        volume *= volumeMultiplier;
        // Ensure volume stays within the 0.0 to 1.0 range
        volume = Math.min(1.0, Math.max(0.0, volume));
        // Call the original setVolume method with modified volume
        originalSetVolume.call(this, volume);
    };
});
