package com.ezkey.seller.auth;

import com.ezkey.seller.error.SellerException;
import org.springframework.core.MethodParameter;
import org.springframework.stereotype.Component;
import org.springframework.web.bind.support.WebDataBinderFactory;
import org.springframework.web.context.request.NativeWebRequest;
import org.springframework.web.context.request.RequestAttributes;
import org.springframework.web.method.support.HandlerMethodArgumentResolver;
import org.springframework.web.method.support.ModelAndViewContainer;

/**
 * Lets a seller controller method declare a {@link SellerUser} parameter and receive the caller
 * verified by {@link SellerAuthInterceptor}. Fails closed (401) if the interceptor did not run.
 */
@Component
public class SellerUserArgumentResolver implements HandlerMethodArgumentResolver {

  @Override
  public boolean supportsParameter(MethodParameter parameter) {
    return SellerUser.class.equals(parameter.getParameterType());
  }

  @Override
  public Object resolveArgument(
      MethodParameter parameter,
      ModelAndViewContainer mavContainer,
      NativeWebRequest webRequest,
      WebDataBinderFactory binderFactory) {
    Object seller =
        webRequest.getAttribute(SellerAuthInterceptor.ATTR_SELLER, RequestAttributes.SCOPE_REQUEST);
    if (seller instanceof SellerUser user) {
      return user;
    }
    throw new SellerException(401, "UNAUTHORIZED", "Authentication required");
  }
}
