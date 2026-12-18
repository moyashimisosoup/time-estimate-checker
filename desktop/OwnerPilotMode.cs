namespace TimeEstimateChecker;

// Build-time feature; ordinary releases never select this profile or origin.
internal static class OwnerPilotMode
{
#if TEC_OWNER_PILOT
    internal const bool Enabled = true;
    internal const string ProfileName = "TimeEstimateCheckerOwnerPilot";
    internal const string HostName = "time-estimate-checker-owner-pilot.local";
    internal const string Title = "時間チェッカー｜本人同期試験（架空記録のみ）";
#else
    internal const bool Enabled = false;
    internal const string ProfileName = "TimeEstimateChecker";
    internal const string HostName = "time-estimate-checker.local";
    internal const string Title = "時間の見積もりの甘さチェッカー";
#endif
    internal const string LocalOrigin = "https://" + HostName;
    internal static string DataRoot(string localAppData) => Path.Combine(localAppData, ProfileName, "data");
    internal static string MutexName(string sid, bool smoke) => @"Local\" + ProfileName + "-" + sid + (smoke ? "-smoke" : "");
    internal static bool ManagedUpdateAllowed => !Enabled;
    internal static void VerifyFixtures()
    {
        string local = Path.GetTempPath();
        string path = DataRoot(local);
        if (Enabled && (Path.GetRelativePath(local,path) != Path.Combine("TimeEstimateCheckerOwnerPilot","data")
            || LocalOrigin != "https://time-estimate-checker-owner-pilot.local"
            || MutexName("synthetic",false) != @"Local\TimeEstimateCheckerOwnerPilot-synthetic"
            || ManagedUpdateAllowed))
            throw new InvalidOperationException("Owner pilot profile isolation fixture failed");
        if (!Enabled && (Path.GetRelativePath(local,path) != Path.Combine("TimeEstimateChecker","data")
            || LocalOrigin != "https://time-estimate-checker.local" || !ManagedUpdateAllowed))
            throw new InvalidOperationException("Ordinary build profile changed");
    }
}
