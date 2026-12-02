package ru.mango.identity;

import java.util.List;
import org.keycloak.models.UserModel;
import org.keycloak.representations.AccessToken;
import org.keycloak.userprofile.UserProfileAttributeValidationContext;
import org.keycloak.validate.SimpleValidator;
import org.keycloak.validate.ValidationContext;
import org.keycloak.validate.ValidationError;
import org.keycloak.validate.ValidatorConfig;

/** Registration remains available. Existing usernames change only through the
 * authenticated coordinator, so Account API/AIA cannot bypass reservations. */
public final class UsernameCoordinatorValidator implements SimpleValidator {
 public String getId(){return "mango-username-coordinator";}
 public ValidationContext validate(Object input,String hint,ValidationContext context,ValidatorConfig config){
  if(!(context instanceof UserProfileAttributeValidationContext profile)){
   context.addError(new ValidationError(getId(),hint,"Username validation unavailable"));return context;
  }
  var attribute=profile.getAttributeContext();UserModel user=attribute.getUser();
  if(user==null)return context;
  String value=input instanceof List<?> values&&values.size()==1?String.valueOf(values.get(0)):"";
  if(user.getUsername()!=null&&user.getUsername().equalsIgnoreCase(value))return context;
  var token=context.getSession().getContext().getBearerToken();
  boolean coordinator=attribute.getContext().isAdminContext()&&token instanceof AccessToken access&&"mango-username-coordinator".equals(access.getIssuedFor());
  if(!coordinator)context.addError(new ValidationError(getId(),hint,"Измените логин в разделе «Единое имя пользователя» в Mango ID."));
  return context;
 }
}
