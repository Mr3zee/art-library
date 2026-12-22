package io.github.mr3zee.artlibrary.library

import io.github.mr3zee.artlibrary.library.v1.AccountService
import io.github.mr3zee.artlibrary.library.v1.AuthenticateRequest
import io.github.mr3zee.artlibrary.library.v1.AuthenticateResponse
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordRequest
import io.github.mr3zee.artlibrary.library.v1.ChangePasswordResponse
import io.github.mr3zee.artlibrary.library.v1.CreateInviteRequest
import io.github.mr3zee.artlibrary.library.v1.CreateInviteResponse
import io.github.mr3zee.artlibrary.library.v1.EndSessionRequest
import io.github.mr3zee.artlibrary.library.v1.EndSessionResponse
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoRequest
import io.github.mr3zee.artlibrary.library.v1.GetInstanceInfoResponse
import io.github.mr3zee.artlibrary.library.v1.RegisterRequest
import io.github.mr3zee.artlibrary.library.v1.RegisterResponse
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionRequest
import io.github.mr3zee.artlibrary.library.v1.ResolveSessionResponse
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileRequest
import io.github.mr3zee.artlibrary.library.v1.UpdateProfileResponse

// TODO(WP3): implement accounts, sessions, and invites.
internal class AccountServiceImpl : AccountService {
    override suspend fun getInstanceInfo(message: GetInstanceInfoRequest): GetInstanceInfoResponse = unimplemented()

    override suspend fun register(message: RegisterRequest): RegisterResponse = unimplemented()

    override suspend fun createInvite(message: CreateInviteRequest): CreateInviteResponse = unimplemented()

    override suspend fun authenticate(message: AuthenticateRequest): AuthenticateResponse = unimplemented()

    override suspend fun resolveSession(message: ResolveSessionRequest): ResolveSessionResponse = unimplemented()

    override suspend fun endSession(message: EndSessionRequest): EndSessionResponse = unimplemented()

    override suspend fun updateProfile(message: UpdateProfileRequest): UpdateProfileResponse = unimplemented()

    override suspend fun changePassword(message: ChangePasswordRequest): ChangePasswordResponse = unimplemented()
}
