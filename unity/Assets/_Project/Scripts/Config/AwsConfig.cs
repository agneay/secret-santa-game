using UnityEngine;

namespace SecretSanta.Config
{
    /// <summary>
    /// Backend settings. None of these are secrets, but real values live only in the
    /// gitignored AwsConfigLocal asset (Assets/_Project/Config/Local/Resources/).
    /// The committed AwsConfig asset keeps empty values, which runs the game on mocks.
    /// </summary>
    [CreateAssetMenu(menuName = "Secret Santa/AWS Config", fileName = "AwsConfig")]
    public sealed class AwsConfig : ScriptableObject
    {
        [Header("Region (one for all four accounts)")]
        public string region = "";

        [Header("Cognito (account A, from Agneay)")]
        public string cognitoUserPoolId = "";
        public string cognitoAppClientId = "";
        public string cognitoIdentityPoolId = "";

        [Header("AppSync (account A, from Agneay)")]
        [Tooltip("https://xxxx.appsync-api.<region>.amazonaws.com/graphql")]
        public string appSyncGraphqlUrl = "";

        [Tooltip("Leave empty: derived from the GraphQL URL (appsync-api → appsync-realtime-api). Set only for a custom domain.")]
        public string appSyncRealtimeUrl = "";

        [Header("Telemetry (account A / B)")]
        public string firehoseStreamName = "";
        [Tooltip("Optional HTTPS endpoint that forwards batched game events to Firehose.")]
        public string firehoseEndpoint = "";

        [Header("Development")]
        [Tooltip("Use in-game mocks instead of AWS. Also used automatically when Cognito values are empty.")]
        public bool useMockBackend = true;

        public bool UseMock =>
            useMockBackend
            || string.IsNullOrWhiteSpace(region)
            || string.IsNullOrWhiteSpace(cognitoAppClientId);
    }
}
