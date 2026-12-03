package com.ezkey.seller.auth;

/**
 * The signed-in user of a seller API request, already verified to have seller access. Port of the
 * {@code user} / {@code profile} pair returned by {@code requireSellerAuth()} in
 * {@code lib/seller/auth.ts}.
 *
 * @param accessToken the caller's Supabase access token, kept only so database functions that rely
 *     on {@code auth.uid()} can be called as this user. Never log or return it.
 */
public record SellerUser(String id, String email, String role, String username, String accessToken) {

  @Override
  public String toString() {
    return "SellerUser[id=" + id + ", role=" + role + ", username=" + username + "]";
  }
}
