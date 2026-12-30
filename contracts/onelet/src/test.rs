use core::cell::Cell;

use soroban_sdk::{
    testutils::{Address as _, Ledger as _, MockAuth, MockAuthInvoke},
    token::{StellarAssetClient, TokenClient},
    Address, BytesN, Env, IntoVal,
};

use super::*;

const TODAY: u32 = 20_817;
const RENT: i128 = 750;
const SAVINGS: i128 = 1_000;

struct World {
    env: Env,
    contract: OneLetClient<'static>,
    money: TokenClient<'static>,
    flat: FlatId,
    listings: Cell<u64>,
}

fn world() -> World {
    let env = Env::default();
    env.mock_all_auths();
    set_day(&env, TODAY);
    let issuer = Address::generate(&env);
    let token = env.register_stellar_asset_contract_v2(issuer).address();
    let contract = OneLetClient::new(&env, &env.register(OneLet, (token.clone(),)));
    World {
        money: TokenClient::new(&env, &token),
        flat: BytesN::from_array(&env, &[7; 32]),
        listings: Cell::new(0),
        contract,
        env,
    }
}

fn set_day(env: &Env, day: u32) {
    env.ledger().set_timestamp(day as u64 * SECONDS_PER_DAY);
}

fn period(from: u32, days: u32) -> Period {
    Period {
        start: TODAY + from,
        end: TODAY + from + days,
    }
}

impl World {
    fn someone(&self) -> Address {
        Address::generate(&self.env)
    }

    fn tenant(&self) -> Address {
        let tenant = self.someone();
        StellarAssetClient::new(&self.env, &self.money.address).mint(&tenant, &SAVINGS);
        tenant
    }

    fn list(&self, landlord: &Address, period: Period) -> u64 {
        let listing = self.listings.get() + 1;
        self.listings.set(listing);
        self.contract
            .list(landlord, &listing, &self.flat, &period, &RENT);
        listing
    }

    fn held(&self) -> i128 {
        self.money.balance(&self.contract.address)
    }
}

#[test]
fn landlord_is_paid_only_when_the_tenant_has_the_keys() {
    let w = world();
    let (landlord, tenant) = (w.someone(), w.tenant());
    let listing = w.list(&landlord, period(5, 365));

    w.contract.pay(&tenant, &listing, &w.flat);
    assert_eq!(w.held(), RENT);
    assert_eq!(w.money.balance(&landlord), 0);

    w.contract.confirm_keys(&listing);
    assert_eq!(w.held(), 0);
    assert_eq!(w.money.balance(&landlord), RENT);
    assert_eq!(
        w.contract.get_listing(&listing).status,
        Status::Let(tenant.clone())
    );
    assert!(!w.contract.is_free(&w.flat, &period(5, 365)));
}

#[test]
fn second_tenant_is_refused_and_keeps_their_money() {
    let w = world();
    let (ada, bola) = (w.tenant(), w.tenant());
    let first = w.list(&w.someone(), period(5, 365));
    let second = w.list(&w.someone(), period(30, 365));

    w.contract.pay(&ada, &first, &w.flat);
    assert_eq!(
        w.contract.try_pay(&bola, &second, &w.flat),
        Err(Ok(Error::DatesTaken))
    );
    assert_eq!(
        w.contract.try_pay(&bola, &first, &w.flat),
        Err(Ok(Error::NotOpen))
    );
    assert_eq!(w.money.balance(&bola), SAVINGS);
    assert_eq!(w.held(), RENT);
}

#[test]
fn flat_stays_taken_after_the_landlord_is_paid() {
    let w = world();
    let landlord = w.someone();
    let first = w.list(&landlord, period(5, 365));
    let second = w.list(&landlord, period(5, 365));
    w.contract.pay(&w.tenant(), &first, &w.flat);
    w.contract.confirm_keys(&first);
    assert_eq!(
        w.contract.try_pay(&w.tenant(), &second, &w.flat),
        Err(Ok(Error::DatesTaken))
    );
}

#[test]
fn back_to_back_tenancies_are_allowed() {
    let w = world();
    let landlord = w.someone();
    let first = w.list(&landlord, period(0, 30));
    let next = w.list(&landlord, period(30, 30));
    w.contract.pay(&w.tenant(), &first, &w.flat);
    w.contract.pay(&w.tenant(), &next, &w.flat);
    assert_eq!(w.contract.get_bookings(&w.flat).len(), 2);
}

#[test]
fn overlap_is_found_from_every_side() {
    let taken = period(10, 10);
    for (from, days, overlaps) in [
        (0, 10, false),
        (0, 11, true),
        (12, 2, true),
        (5, 30, true),
        (19, 5, true),
        (20, 5, false),
    ] {
        assert_eq!(period(from, days).overlaps(&taken), overlaps);
        assert_eq!(taken.overlaps(&period(from, days)), overlaps);
    }
}

#[test]
fn tenant_must_have_read_the_listed_meter() {
    let w = world();
    let tenant = w.tenant();
    let listing = w.list(&w.someone(), period(5, 365));
    let other_flat = BytesN::from_array(&w.env, &[8; 32]);
    assert_eq!(
        w.contract.try_pay(&tenant, &listing, &other_flat),
        Err(Ok(Error::WrongFlat))
    );
    assert_eq!(w.money.balance(&tenant), SAVINGS);
}

#[test]
fn rent_comes_back_when_the_keys_never_do() {
    let w = world();
    let tenant = w.tenant();
    let listing = w.list(&w.someone(), period(5, 365));
    w.contract.pay(&tenant, &listing, &w.flat);

    set_day(&w.env, TODAY + 5 + KEY_GRACE_DAYS - 1);
    assert_eq!(
        w.contract.try_refund(&listing),
        Err(Ok(Error::TooEarlyToRefund))
    );

    set_day(&w.env, TODAY + 5 + KEY_GRACE_DAYS);
    w.contract.refund(&listing);
    assert_eq!(w.money.balance(&tenant), SAVINGS);
    assert!(w.contract.is_free(&w.flat, &period(5, 365)));

    assert_eq!(w.contract.try_refund(&listing), Err(Ok(Error::NotHeld)));
    assert_eq!(
        w.contract.try_confirm_keys(&listing),
        Err(Ok(Error::NotHeld))
    );
}

#[test]
fn rent_cannot_be_refunded_after_the_keys_are_confirmed() {
    let w = world();
    let listing = w.list(&w.someone(), period(0, 365));
    w.contract.pay(&w.tenant(), &listing, &w.flat);
    w.contract.confirm_keys(&listing);
    set_day(&w.env, TODAY + 100);
    assert_eq!(w.contract.try_refund(&listing), Err(Ok(Error::NotHeld)));
    assert_eq!(w.contract.try_cancel(&listing), Err(Ok(Error::NotOpen)));
}

#[test]
fn landlord_can_call_it_off() {
    let w = world();
    let (landlord, tenant) = (w.someone(), w.tenant());
    let open = w.list(&landlord, period(5, 365));
    w.contract.cancel(&open);
    assert_eq!(
        w.contract.try_pay(&tenant, &open, &w.flat),
        Err(Ok(Error::NotOpen))
    );

    let paid = w.list(&landlord, period(5, 365));
    w.contract.pay(&tenant, &paid, &w.flat);
    w.contract.cancel(&paid);
    assert_eq!(w.money.balance(&tenant), SAVINGS);
    assert!(w.contract.is_free(&w.flat, &period(5, 365)));
}

#[test]
fn a_refund_frees_only_its_own_days() {
    let w = world();
    let landlord = w.someone();
    let first = w.list(&landlord, period(0, 30));
    let next = w.list(&landlord, period(30, 30));
    w.contract.pay(&w.tenant(), &first, &w.flat);
    w.contract.pay(&w.tenant(), &next, &w.flat);
    w.contract.cancel(&first);
    assert!(w.contract.is_free(&w.flat, &period(0, 30)));
    assert!(!w.contract.is_free(&w.flat, &period(30, 30)));
}

#[test]
fn tenancies_that_ended_are_forgotten() {
    let w = world();
    let listing = w.list(&w.someone(), period(0, 30));
    w.contract.pay(&w.tenant(), &listing, &w.flat);
    set_day(&w.env, TODAY + 30);
    assert_eq!(w.contract.get_bookings(&w.flat).len(), 0);
}

#[test]
fn bad_listings_are_refused() {
    let w = world();
    let landlord = w.someone();
    let list = |period: Period, rent: i128| {
        w.contract
            .try_list(&landlord, &1, &w.flat, &period, &rent)
            .err()
            .map(|e| e.unwrap())
    };
    for rent in [0, -1] {
        assert_eq!(list(period(5, 30), rent), Some(Error::InvalidRent));
    }
    let yesterday = Period {
        start: TODAY - 1,
        end: TODAY + 30,
    };
    for bad in [
        yesterday,
        period(5, 0),
        period(MAX_DAYS_AHEAD + 1, 30),
        period(5, MAX_PERIOD_DAYS + 1),
        Period {
            start: TODAY + 9,
            end: TODAY + 5,
        },
    ] {
        assert_eq!(list(bad, RENT), Some(Error::InvalidPeriod));
    }
    assert_eq!(list(period(MAX_DAYS_AHEAD, MAX_PERIOD_DAYS), RENT), None);
}

#[test]
fn a_listing_cannot_be_overwritten() {
    let w = world();
    let landlord = w.someone();
    let listing = w.list(&landlord, period(5, 30));
    assert_eq!(
        w.contract
            .try_list(&w.someone(), &listing, &w.flat, &period(5, 30), &1),
        Err(Ok(Error::ListingNumberUsed))
    );
    assert_eq!(w.contract.get_listing(&listing).landlord, landlord);
}

#[test]
fn stale_listing_cannot_be_paid() {
    let w = world();
    let listing = w.list(&w.someone(), period(1, 30));
    set_day(&w.env, TODAY + 2);
    assert_eq!(
        w.contract.try_pay(&w.tenant(), &listing, &w.flat),
        Err(Ok(Error::MoveInPassed))
    );
}

#[test]
fn unknown_listing_is_reported() {
    let w = world();
    assert_eq!(
        w.contract.try_get_listing(&99),
        Err(Ok(Error::ListingNotFound))
    );
}

#[test]
fn a_flat_holds_a_limited_number_of_bookings() {
    let w = world();
    let landlord = w.someone();
    for day in 0..MAX_BOOKINGS {
        let listing = w.list(&landlord, period(day, 1));
        w.contract.pay(&w.tenant(), &listing, &w.flat);
    }
    let extra = w.list(&landlord, period(MAX_BOOKINGS, 1));
    assert_eq!(
        w.contract.try_pay(&w.tenant(), &extra, &w.flat),
        Err(Ok(Error::TooManyBookings))
    );
}

/// Runs `call` with only `signer`'s approval of `function`, and reports whether it was allowed.
fn allowed_by(w: &World, signer: &Address, function: &'static str, listing: u64) -> bool {
    w.env.mock_auths(&[MockAuth {
        address: signer,
        invoke: &MockAuthInvoke {
            contract: &w.contract.address,
            fn_name: function,
            args: (listing,).into_val(&w.env),
            sub_invokes: &[],
        },
    }]);
    match function {
        "confirm_keys" => w.contract.try_confirm_keys(&listing).is_ok(),
        "cancel" => w.contract.try_cancel(&listing).is_ok(),
        _ => unreachable!(),
    }
}

#[test]
fn only_the_right_person_can_move_the_rent() {
    let w = world();
    let (landlord, tenant) = (w.someone(), w.tenant());
    let first = w.list(&landlord, period(0, 30));
    let next = w.list(&landlord, period(30, 30));
    w.contract.pay(&tenant, &first, &w.flat);
    w.contract.pay(&w.tenant(), &next, &w.flat);

    assert!(!allowed_by(&w, &landlord, "confirm_keys", first));
    assert!(!allowed_by(&w, &tenant, "cancel", first));
    assert!(allowed_by(&w, &tenant, "confirm_keys", first));
    assert!(allowed_by(&w, &landlord, "cancel", next));
}

#[test]
fn a_tenant_who_cannot_pay_takes_no_days() {
    let w = world();
    let listing = w.list(&w.someone(), period(5, 30));
    assert!(w.contract.try_pay(&w.someone(), &listing, &w.flat).is_err());
    assert!(w.contract.is_free(&w.flat, &period(5, 30)));
}
