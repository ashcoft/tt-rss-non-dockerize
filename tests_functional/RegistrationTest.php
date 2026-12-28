<?php
use PHPUnit\Framework\TestCase;

/**
 * Rules for self-service registration.
 *
 * The validator is deliberately free of database access so the input rules can
 * be exercised without a database; the uniqueness checks live in the handler
 * next to the query.
 */
final class RegistrationTest extends TestCase {
    /** @return string|null */
    private function validate(string $login, string $password, string $email = '') {
        $method = new ReflectionMethod('Handler_Public', '_validate_registration');
        $method->setAccessible(true);

        return $method->invoke(null, $login, $password, $email);
    }

    public function test_registration_is_off_by_default(): void {
        $this->assertFalse((bool) Config::get(Config::ENABLE_REGISTRATION));
    }

    public function test_new_accounts_need_approval_by_default(): void {
        $this->assertTrue((bool) Config::get(Config::REGISTRATION_NEEDS_APPROVAL));
    }

    public function test_accepts_a_plain_username_and_password(): void {
        $this->assertNull($this->validate('newuser', 'correct horse battery'));
    }

    public function test_accepts_an_optional_valid_email(): void {
        $this->assertNull($this->validate('newuser', 'correct horse battery', 'user@example.com'));
    }

    public function test_rejects_a_username_that_is_too_short(): void {
        $this->assertNotNull($this->validate('ab', 'correct horse battery'));
    }

    public function test_rejects_a_username_that_is_too_long(): void {
        $this->assertNotNull($this->validate(str_repeat('a', 121), 'correct horse battery'));
    }

    public function test_rejects_a_username_with_unsafe_characters(): void {
        foreach (['has space', 'semi;colon', 'quote"', 'slash/', 'back\\slash', "newline\n", '<script>'] as $login) {
            $this->assertNotNull($this->validate($login, 'correct horse battery'), $login);
        }
    }

    public function test_rejects_a_password_below_the_minimum(): void {
        $this->assertNotNull($this->validate('newuser', 'short'));
    }

    public function test_accepts_a_password_exactly_at_the_minimum(): void {
        $this->assertNull($this->validate('newuser', str_repeat('x', 8)));
    }

    public function test_rejects_a_malformed_email(): void {
        foreach (['not-an-email', 'user@', '@example.com', 'user@example'] as $email) {
            $this->assertNotNull($this->validate('newuser', 'correct horse battery', $email), $email);
        }
    }

    public function test_rejects_an_email_longer_than_the_column(): void {
        $email = str_repeat('a', 250) . '@example.com';
        $this->assertNotNull($this->validate('newuser', 'correct horse battery', $email));
    }
}
