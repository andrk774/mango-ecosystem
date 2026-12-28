export function realm(secrets,{local=false,accountEvents=false,profileEvents=false}={}) {
  const domain=local?'mango.localhost':'mangoecosystem.ru';
  const definitions=[['mango-portal',`https://${domain}/auth/callback`,`https://${domain}/auth/backchannel-logout`],['socialnet-web',`https://social.${domain}/api/v1/auth/oidc/mango/callback`,`https://social.${domain}/api/v1/auth/oidc/mango/backchannel`],['mango-messenger-web',`https://messenger.${domain}/v1/auth/oidc/mango/callback`,`https://messenger.${domain}/v1/auth/oidc/mango/backchannel-logout`],['cloudbox-web',`https://cloud.${domain}/api/auth/oidc/mango/callback`,`https://cloud.${domain}/api/auth/oidc/mango/backchannel-logout`]];
  const clients=definitions.map(([clientId,redirect,backchannel])=>{
    const secret=secrets[clientId];if(typeof secret!=='string'||secret.length<32)throw new Error('Missing unique secret: '+clientId);
    return {clientId,secret,enabled:true,protocol:'openid-connect',publicClient:false,fullScopeAllowed:false,standardFlowEnabled:true,directAccessGrantsEnabled:false,implicitFlowEnabled:false,serviceAccountsEnabled:false,redirectUris:[redirect],webOrigins:[new URL(redirect).origin],attributes:{'pkce.code.challenge.method':'S256','post.logout.redirect.uris':new URL(redirect).origin+(clientId==='mango-messenger-web'?'/web/':'/'),'backchannel.logout.url':backchannel,'backchannel.logout.session.required':'true','backchannel.logout.revoke.offline.tokens':'true'},defaultClientScopes:['web-origins','acr','profile','email'],optionalClientScopes:[]};
  });
  for(const [clientId,host] of [['mango-workspace','workspace'],['mango-bank','bank']]){
    if(secrets[clientId]===undefined)continue;
    const secret=secrets[clientId], origin='https://'+host+'.'+domain;
    if(typeof secret!=='string'||secret.trim().length<32)throw new Error('Missing unique secret: '+clientId);
    clients.push({clientId,secret,enabled:true,protocol:'openid-connect',publicClient:false,fullScopeAllowed:false,
      standardFlowEnabled:true,directAccessGrantsEnabled:false,implicitFlowEnabled:false,serviceAccountsEnabled:false,
      redirectUris:[origin+'/auth/callback'],webOrigins:[origin],defaultClientScopes:['profile'],optionalClientScopes:[],
      attributes:{'pkce.code.challenge.method':'S256','use.refresh.tokens':'false'}});
  }
  if(new Set(clients.map(c=>c.secret)).size!==clients.length)throw new Error('Client secrets must differ');
  // Native clients exist but cannot authenticate until verified app/loopback redirects are configured.
  for(const clientId of ['mango-messenger-android','cloudbox-desktop'])clients.push({clientId,enabled:false,protocol:'openid-connect',publicClient:true,fullScopeAllowed:false,standardFlowEnabled:true,directAccessGrantsEnabled:false,implicitFlowEnabled:false,redirectUris:[],webOrigins:[],attributes:{'pkce.code.challenge.method':'S256'},defaultClientScopes:['profile','email'],optionalClientScopes:[]});
  // The mobile flow has one literal redirect, public authorization code and mandatory PKCE.
  if(local) clients.push({clientId:'mango-mobile-bridge',enabled:true,protocol:'openid-connect',publicClient:true,
    fullScopeAllowed:false,standardFlowEnabled:true,directAccessGrantsEnabled:false,implicitFlowEnabled:false,
    serviceAccountsEnabled:false,redirectUris:['app.mango.bridge:/oauth2redirect'],webOrigins:[],
    attributes:{'pkce.code.challenge.method':'S256','use.refresh.tokens':'false'},
    defaultClientScopes:['profile'],optionalClientScopes:[]});
  const enabledEventTypes=['LOGIN','LOGIN_ERROR','LOGOUT','REGISTER','UPDATE_PASSWORD','UPDATE_EMAIL',
    'UPDATE_TOTP','REMOVE_TOTP','VERIFY_EMAIL','RESET_PASSWORD','UPDATE_CREDENTIAL','REMOVE_CREDENTIAL'];
  if(accountEvents===true) enabledEventTypes.push('GRANT_CONSENT','UPDATE_CONSENT','REVOKE_GRANT',
    'USER_DISABLED_BY_TEMPORARY_LOCKOUT','USER_DISABLED_BY_PERMANENT_LOCKOUT');
  // Keycloak may store previous and updated profile values for every user.
  if(profileEvents===true) enabledEventTypes.push('UPDATE_PROFILE');
  return {realm:'mango-ecosystem',enabled:true,displayName:'Mango ID',sslRequired:'all',loginTheme:'mango',internationalizationEnabled:true,supportedLocales:['ru','en'],defaultLocale:'ru',registrationAllowed:true,registrationEmailAsUsername:false,loginWithEmailAllowed:true,duplicateEmailsAllowed:false,verifyEmail:true,resetPasswordAllowed:true,rememberMe:true,editUsernameAllowed:false,bruteForceProtected:true,permanentLockout:false,failureFactor:5,waitIncrementSeconds:60,maxFailureWaitSeconds:900,minimumQuickLoginWaitSeconds:60,maxDeltaTimeSeconds:43200,passwordPolicy:'length(12) and notUsername(undefined) and notEmail(undefined)',accessTokenLifespan:300,ssoSessionIdleTimeout:1800,ssoSessionMaxLifespan:28800,ssoSessionIdleTimeoutRememberMe:604800,ssoSessionMaxLifespanRememberMe:2592000,revokeRefreshToken:true,refreshTokenMaxReuse:0,eventsEnabled:true,eventsExpiration:2592000,adminEventsEnabled:true,adminEventsDetailsEnabled:false,enabledEventTypes,webAuthnPolicyRpEntityName:'Mango ID',webAuthnPolicyPasswordlessRpEntityName:'Mango ID',webAuthnPolicyPasswordlessUserVerificationRequirement:'required',requiredActions:[{alias:'CONFIGURE_TOTP',name:'Configure OTP',providerId:'CONFIGURE_TOTP',enabled:true,defaultAction:false},{alias:'VERIFY_EMAIL',name:'Verify Email',providerId:'VERIFY_EMAIL',enabled:true,defaultAction:true},{alias:'UPDATE_PASSWORD',name:'Update Password',providerId:'UPDATE_PASSWORD',enabled:true,defaultAction:false},{alias:'webauthn-register-passwordless',name:'Register passkey',providerId:'webauthn-register-passwordless',enabled:true,defaultAction:false}],clients};
}
