import { HttpException, HttpStatus } from '@nestjs/common';

export class ForceRefreshRequiresSignInException extends HttpException {
    constructor() {
        super(
            {
                code: 'force_refresh_requires_sign_in',
                message: 'Force refresh needs a signed-in account',
            },
            HttpStatus.UNAUTHORIZED
        );
    }
}