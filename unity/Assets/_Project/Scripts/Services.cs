using SecretSanta.Api;
using SecretSanta.Auth;
using SecretSanta.Config;
using SecretSanta.Net.GraphQL;
using UnityEngine;

namespace SecretSanta
{
    /// <summary>
    /// One shared instance of each service for the whole game, so the sign-in screen,
    /// the lobby and the realtime socket all use the same session.
    /// </summary>
    public static class Services
    {
        static IAuthService _auth;
        static ISecretSantaApi _api;

        [RuntimeInitializeOnLoadMethod(RuntimeInitializeLoadType.SubsystemRegistration)]
        static void ResetStatics()
        {
            _auth = null;
            _api = null;
        }

        public static AwsConfig Config => AwsConfigProvider.Current;

        public static IAuthService Auth => _auth ?? (_auth = AuthServiceFactory.Create(Config));

        public static ISecretSantaApi Api => _api ?? (_api = CreateApi());

        static ISecretSantaApi CreateApi()
        {
            var config = Config;
            if (config.UseMock || Auth.IsMock || string.IsNullOrWhiteSpace(config.appSyncGraphqlUrl))
                return new MockSecretSantaApi();

            var gql = new GraphQLClient(config.appSyncGraphqlUrl, Auth);
            var realtime = new AppSyncRealtimeClient(gql, config.appSyncRealtimeUrl);
            return new AppSyncSecretSantaApi(gql, realtime);
        }
    }
}
