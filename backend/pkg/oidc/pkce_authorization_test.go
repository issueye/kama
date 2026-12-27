package oidc

import (
	"errors"
	"net/url"
	"strings"
	"testing"
)

func TestS256ChallengeKnownVectorAndVerify(t *testing.T) {
	verifier := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	challenge, err := S256Challenge(verifier)
	if err != nil {
		t.Fatalf("challenge: %v", err)
	}
	const want = "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM"
	if challenge != want {
		t.Fatalf("challenge = %q, want %q", challenge, want)
	}
	if err := VerifyS256Challenge(verifier, challenge, CodeChallengeMethodS256); err != nil {
		t.Fatalf("verify: %v", err)
	}
}

func TestS256ChallengeRejectsInvalidInputs(t *testing.T) {
	validVerifier := "dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk"
	validChallenge, err := S256Challenge(validVerifier)
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name      string
		verifier  string
		challenge string
		method    string
		want      error
	}{
		{name: "short verifier", verifier: "short", challenge: validChallenge, method: CodeChallengeMethodS256, want: ErrInvalidCodeVerifier},
		{name: "illegal verifier character", verifier: strings.Repeat("!", 43), challenge: validChallenge, method: CodeChallengeMethodS256, want: ErrInvalidCodeVerifier},
		{name: "plain method", verifier: validVerifier, challenge: validChallenge, method: "plain", want: ErrInvalidChallenge},
		{name: "wrong challenge", verifier: validVerifier, challenge: "AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA", method: CodeChallengeMethodS256, want: ErrInvalidChallenge},
		{name: "malformed challenge", verifier: validVerifier, challenge: "not+base64url", method: CodeChallengeMethodS256, want: ErrInvalidChallenge},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			err := VerifyS256Challenge(test.verifier, test.challenge, test.method)
			if !errors.Is(err, test.want) {
				t.Fatalf("error = %v, want %v", err, test.want)
			}
		})
	}
}

func TestParseAuthorizationRequestSuccess(t *testing.T) {
	challenge, err := S256Challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
	if err != nil {
		t.Fatal(err)
	}
	values := validAuthorizationValues(challenge)
	request, err := ParseAuthorizationRequest(values)
	if err != nil {
		t.Fatalf("parse: %v", err)
	}
	if request.ResponseType != "code" || request.ClientID != "client-1" ||
		request.Scope != "openid profile" || request.State != "state-1" || request.Nonce != "nonce-1" {
		t.Fatalf("unexpected request: %+v", request)
	}
	if got := request.ScopeValues(); len(got) != 2 || got[0] != "openid" || got[1] != "profile" {
		t.Fatalf("scope values = %v", got)
	}
}

func TestParseAuthorizationRequestRejectsInvalidAndDuplicateParameters(t *testing.T) {
	challenge, err := S256Challenge("dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk")
	if err != nil {
		t.Fatal(err)
	}
	tests := []struct {
		name   string
		mutate func(url.Values)
		want   error
	}{
		{name: "missing response type", mutate: func(v url.Values) { v.Del("response_type") }, want: ErrInvalidAuthorizationRequest},
		{name: "implicit response type", mutate: func(v url.Values) { v.Set("response_type", "id_token") }, want: ErrInvalidAuthorizationRequest},
		{name: "missing client id", mutate: func(v url.Values) { v.Del("client_id") }, want: ErrInvalidAuthorizationRequest},
		{name: "relative redirect", mutate: func(v url.Values) { v.Set("redirect_uri", "/callback") }, want: ErrInvalidAuthorizationRequest},
		{name: "missing openid scope", mutate: func(v url.Values) { v.Set("scope", "profile") }, want: ErrInvalidAuthorizationRequest},
		{name: "double scope spacing", mutate: func(v url.Values) { v.Set("scope", "openid  profile") }, want: ErrInvalidAuthorizationRequest},
		{name: "non ascii scope", mutate: func(v url.Values) { v.Set("scope", "openid 用户") }, want: ErrInvalidAuthorizationRequest},
		{name: "missing state", mutate: func(v url.Values) { v.Del("state") }, want: ErrInvalidAuthorizationRequest},
		{name: "missing nonce", mutate: func(v url.Values) { v.Del("nonce") }, want: ErrInvalidAuthorizationRequest},
		{name: "missing PKCE", mutate: func(v url.Values) { v.Del("code_challenge"); v.Del("code_challenge_method") }, want: ErrInvalidAuthorizationRequest},
		{name: "plain PKCE", mutate: func(v url.Values) { v.Set("code_challenge_method", "plain") }, want: ErrInvalidAuthorizationRequest},
		{name: "malformed challenge", mutate: func(v url.Values) { v.Set("code_challenge", "short") }, want: ErrInvalidAuthorizationRequest},
		{name: "duplicate client id", mutate: func(v url.Values) { v.Add("client_id", "client-2") }, want: ErrDuplicateAuthorizationParameter},
		{name: "duplicate unknown parameter", mutate: func(v url.Values) { v.Add("unknown", "one"); v.Add("unknown", "two") }, want: ErrDuplicateAuthorizationParameter},
	}
	for _, test := range tests {
		t.Run(test.name, func(t *testing.T) {
			values := validAuthorizationValues(challenge)
			test.mutate(values)
			_, err := ParseAuthorizationRequest(values)
			if !errors.Is(err, test.want) {
				t.Fatalf("error = %v, want %v", err, test.want)
			}
		})
	}
}

func validAuthorizationValues(challenge string) url.Values {
	return url.Values{
		"response_type":         {"code"},
		"client_id":             {"client-1"},
		"redirect_uri":          {"https://client.example.com/callback"},
		"scope":                 {"openid profile"},
		"state":                 {"state-1"},
		"nonce":                 {"nonce-1"},
		"code_challenge":        {challenge},
		"code_challenge_method": {CodeChallengeMethodS256},
	}
}
