//! One flat, one rent.
//!
//! A flat is named by the fingerprint of its electricity meter number. The contract
//! holds a tenant's rent until they have the keys, and refuses a second payment for
//! the same flat on the same days, whichever agent listed it.
#![no_std]

mod types;

#[cfg(test)]
mod test;

pub use types::*;

use soroban_sdk::{contract, contractimpl, token::TokenClient, Address, Env, Vec};

const SECONDS_PER_DAY: u64 = 24 * 60 * 60;

/// How long after the first day a tenant can wait for the keys before anyone may refund them.
pub const KEY_GRACE_DAYS: u32 = 3;
/// Limits on how far ahead and how long one payment can block a flat.
pub const MAX_DAYS_AHEAD: u32 = 180;
pub const MAX_PERIOD_DAYS: u32 = 2 * 366;
/// Keeps the overlap check cheap.
pub const MAX_BOOKINGS: u32 = 24;

/// Records are kept live for 120 days after each change, at about 5 seconds a ledger.
/// An older record is archived, not lost: the network restores it when it is next used.
const LEDGERS_PER_DAY: u32 = 17_280;
const KEEP_LEDGERS: u32 = 120 * LEDGERS_PER_DAY;
const RENEW_BELOW_LEDGERS: u32 = 90 * LEDGERS_PER_DAY;

#[contract]
pub struct OneLet;

#[contractimpl]
impl OneLet {
    /// `token` is the money that rent is paid in. Nobody can change it, and there is no admin.
    pub fn __constructor(env: Env, token: Address) {
        env.storage().instance().set(&DataKey::Token, &token);
    }

    /// Offers a flat for `period` under a number the landlord picks, such as a random one.
    ///
    /// The contract does not count listings itself: a shared counter would make landlords
    /// who list at the same moment fail. Listing takes no days, only a payment does.
    pub fn list(
        env: Env,
        landlord: Address,
        listing: u64,
        flat: FlatId,
        period: Period,
        rent: i128,
    ) -> Result<(), Error> {
        landlord.require_auth();
        if rent <= 0 {
            return Err(Error::InvalidRent);
        }
        let today = today(&env);
        let valid = period.start >= today
            && period.start <= today + MAX_DAYS_AHEAD
            && period.end > period.start
            && period.end - period.start <= MAX_PERIOD_DAYS;
        if !valid {
            return Err(Error::InvalidPeriod);
        }

        if env.storage().persistent().has(&DataKey::Listing(listing)) {
            return Err(Error::ListingNumberUsed);
        }
        save_listing(
            &env,
            listing,
            &Listing {
                landlord,
                flat: flat.clone(),
                period,
                rent,
                status: Status::Open,
            },
        );
        Listed { flat, listing }.publish(&env);
        Ok(())
    }

    /// Pays the rent into the contract and takes the flat for the listing's days.
    ///
    /// `flat` comes from the meter number the tenant read at the viewing, so a listing
    /// that names a different meter is refused before any money moves.
    pub fn pay(env: Env, tenant: Address, listing: u64, flat: FlatId) -> Result<(), Error> {
        tenant.require_auth();
        let mut offer = load_listing(&env, listing)?;
        if offer.flat != flat {
            return Err(Error::WrongFlat);
        }
        if offer.status != Status::Open {
            return Err(Error::NotOpen);
        }
        if offer.period.start < today(&env) {
            return Err(Error::MoveInPassed);
        }

        let mut bookings = current_bookings(&env, &flat);
        if is_taken(&bookings, &offer.period) {
            return Err(Error::DatesTaken);
        }
        if bookings.len() >= MAX_BOOKINGS {
            return Err(Error::TooManyBookings);
        }
        bookings.push_back(Booking {
            listing,
            period: offer.period,
        });
        save_bookings(&env, &flat, &bookings);
        offer.status = Status::Held(tenant.clone());
        save_listing(&env, listing, &offer);

        token(&env).transfer(&tenant, env.current_contract_address(), &offer.rent);
        RentHeld {
            flat,
            listing,
            tenant,
        }
        .publish(&env);
        Ok(())
    }

    /// The tenant has the keys: pays the landlord. Meant to be done at the door, so the
    /// landlord sees the money arrive as the keys change hands.
    pub fn confirm_keys(env: Env, listing: u64) -> Result<(), Error> {
        let mut offer = load_listing(&env, listing)?;
        let Status::Held(tenant) = offer.status else {
            return Err(Error::NotHeld);
        };
        tenant.require_auth();
        offer.status = Status::Let(tenant);
        save_listing(&env, listing, &offer);

        token(&env).transfer(
            &env.current_contract_address(),
            &offer.landlord,
            &offer.rent,
        );
        KeysConfirmed {
            flat: offer.flat,
            listing,
        }
        .publish(&env);
        Ok(())
    }

    /// Returns the rent when the keys never came. Anyone may call this, because the money
    /// can only go back to the tenant.
    pub fn refund(env: Env, listing: u64) -> Result<(), Error> {
        let offer = load_listing(&env, listing)?;
        let Status::Held(tenant) = offer.status.clone() else {
            return Err(Error::NotHeld);
        };
        if today(&env) < offer.period.start + KEY_GRACE_DAYS {
            return Err(Error::TooEarlyToRefund);
        }
        give_back(&env, listing, offer, tenant);
        Ok(())
    }

    /// The landlord calls it off: takes down an open listing, or returns the held rent.
    pub fn cancel(env: Env, listing: u64) -> Result<(), Error> {
        let mut offer = load_listing(&env, listing)?;
        offer.landlord.require_auth();
        match offer.status.clone() {
            Status::Open => {
                offer.status = Status::Withdrawn;
                save_listing(&env, listing, &offer);
                ListingWithdrawn {
                    flat: offer.flat,
                    listing,
                }
                .publish(&env);
                Ok(())
            }
            Status::Held(tenant) => {
                give_back(&env, listing, offer, tenant);
                Ok(())
            }
            _ => Err(Error::NotOpen),
        }
    }

    pub fn get_listing(env: Env, listing: u64) -> Result<Listing, Error> {
        load_listing(&env, listing)
    }

    /// The flat's paid days that have not ended yet.
    pub fn get_bookings(env: Env, flat: FlatId) -> Vec<Booking> {
        current_bookings(&env, &flat)
    }

    pub fn is_free(env: Env, flat: FlatId, period: Period) -> bool {
        !is_taken(&current_bookings(&env, &flat), &period)
    }

    pub fn get_token(env: Env) -> Address {
        token(&env).address
    }
}

fn give_back(env: &Env, listing: u64, mut offer: Listing, tenant: Address) {
    let mut bookings = current_bookings(env, &offer.flat);
    if let Some(index) = bookings.iter().position(|b| b.listing == listing) {
        bookings.remove(index as u32);
    }
    save_bookings(env, &offer.flat, &bookings);
    offer.status = Status::Refunded(tenant.clone());
    save_listing(env, listing, &offer);

    token(env).transfer(&env.current_contract_address(), &tenant, &offer.rent);
    RentRefunded {
        flat: offer.flat,
        listing,
    }
    .publish(env);
}

fn is_taken(bookings: &Vec<Booking>, period: &Period) -> bool {
    bookings.iter().any(|b| b.period.overlaps(period))
}

fn today(env: &Env) -> u32 {
    (env.ledger().timestamp() / SECONDS_PER_DAY) as u32
}

fn token(env: &Env) -> TokenClient<'_> {
    let address = env.storage().instance().get(&DataKey::Token).unwrap();
    TokenClient::new(env, &address)
}

fn load_listing(env: &Env, listing: u64) -> Result<Listing, Error> {
    env.storage()
        .persistent()
        .get(&DataKey::Listing(listing))
        .ok_or(Error::ListingNotFound)
}

fn save_listing(env: &Env, listing: u64, value: &Listing) {
    let key = DataKey::Listing(listing);
    env.storage().persistent().set(&key, value);
    keep(env, &key);
}

fn current_bookings(env: &Env, flat: &FlatId) -> Vec<Booking> {
    let stored: Vec<Booking> = env
        .storage()
        .persistent()
        .get(&DataKey::Bookings(flat.clone()))
        .unwrap_or(Vec::new(env));
    let today = today(env);
    let mut current = Vec::new(env);
    for booking in stored.iter().filter(|b| b.period.end > today) {
        current.push_back(booking);
    }
    current
}

fn save_bookings(env: &Env, flat: &FlatId, bookings: &Vec<Booking>) {
    let key = DataKey::Bookings(flat.clone());
    env.storage().persistent().set(&key, bookings);
    keep(env, &key);
}

fn keep(env: &Env, key: &DataKey) {
    env.storage()
        .persistent()
        .extend_ttl(key, RENEW_BELOW_LEDGERS, KEEP_LEDGERS);
    env.storage()
        .instance()
        .extend_ttl(RENEW_BELOW_LEDGERS, KEEP_LEDGERS);
}
